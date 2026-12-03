import { createHash, randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { MonitorFailureCode } from './httpMonitorChecker.js'
import { createIncidentNotificationOutbox } from '../../../api/src/services/notificationOutbox.js'

const LOCK_KEY_PREFIX = 'veyra:monitor-check-lock:'
const MAX_TIMEOUT_SECONDS = 300
const LOCK_GRACE_MS = 30_000
const EXTEND_LOCK_SCRIPT = `
  if redis.call('get', KEYS[1]) == ARGV[1] then
    return redis.call('pexpire', KEYS[1], ARGV[2])
  end
  return 0
`
const RELEASE_LOCK_SCRIPT = `
  if redis.call('get', KEYS[1]) == ARGV[1] then
    return redis.call('del', KEYS[1])
  end
  return 0
`
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function monitorCheckExecutionId(monitorId, jobId) {
  if (typeof jobId !== 'string' || jobId.length === 0) throw new Error('Invalid monitor job execution identity')
  return createHash('sha256').update(`${monitorId}\0${jobId}`).digest('hex')
}

function hasValidTimeout(monitor) {
  return Number.isInteger(monitor.timeoutSeconds)
    && monitor.timeoutSeconds >= 1
    && monitor.timeoutSeconds <= MAX_TIMEOUT_SECONDS
}

function lockTtlFor(monitor) {
  return (hasValidTimeout(monitor) ? monitor.timeoutSeconds * 1_000 : 0) + LOCK_GRACE_MS
}

const FAILURE_STATUSES = new Set(['FAILED', 'TIMED_OUT'])
const ACTIVE_INCIDENT_STATUSES = ['OPEN', 'ACKNOWLEDGED']

function activeIncidentWhere(monitor) {
  return {
    monitorId: monitor.id,
    workspaceId: monitor.workspaceId,
    status: { in: ACTIVE_INCIDENT_STATUSES },
  }
}

async function hasFailureStreak(prisma, monitor) {
  if (!Number.isInteger(monitor.failureThreshold) || monitor.failureThreshold < 1) return false

  const recentChecks = await prisma.monitorCheck.findMany({
    where: { monitorId: monitor.id, workspaceId: monitor.workspaceId },
    select: { status: true },
    orderBy: [
      { checkedAt: 'desc' },
      { createdAt: 'desc' },
      { id: 'desc' },
    ],
    take: monitor.failureThreshold,
  })

  let consecutiveFailures = 0
  for (const check of recentChecks) {
    if (!FAILURE_STATUSES.has(check.status)) break
    consecutiveFailures += 1
  }
  return consecutiveFailures >= monitor.failureThreshold
}

async function hasRecoveryStreak(prisma, monitor) {
  if (!Number.isInteger(monitor.recoveryThreshold) || monitor.recoveryThreshold < 1) return false

  const recentChecks = await prisma.monitorCheck.findMany({
    where: { monitorId: monitor.id, workspaceId: monitor.workspaceId },
    select: { status: true },
    orderBy: [
      { checkedAt: 'desc' },
      { createdAt: 'desc' },
      { id: 'desc' },
    ],
    take: monitor.recoveryThreshold,
  })

  let consecutiveSuccesses = 0
  for (const check of recentChecks) {
    if (check.status !== 'SUCCEEDED') break
    consecutiveSuccesses += 1
  }
  return consecutiveSuccesses >= monitor.recoveryThreshold
}

async function resolveIncidentForRecoveryStreak(prisma, monitor, check, recoveryCount) {
  await prisma.$transaction(async (tx) => {
    const incident = await tx.incident.findFirst({
      where: activeIncidentWhere(monitor),
      select: { id: true },
    })
    if (!incident) return

    const resolvedAt = check.completedAt
    const resolution = await tx.incident.updateMany({
      where: { ...activeIncidentWhere(monitor), id: incident.id },
      data: { status: 'RESOLVED', resolvedAt },
    })
    if (resolution.count !== 1) return

    await tx.incidentEvent.create({
      data: {
        workspaceId: monitor.workspaceId,
        incidentId: incident.id,
        type: 'RESOLVED',
        message: `Monitor recovered after ${recoveryCount} consecutive successful checks.`,
        metadata: {
          monitorId: monitor.id,
          recoveryCount,
          recoveryThreshold: monitor.recoveryThreshold,
          latestCheckId: check.id,
        },
      },
    })
    await createIncidentNotificationOutbox(tx, {
      workspaceId: monitor.workspaceId,
      incidentId: incident.id,
      incidentEventType: 'RESOLVED',
    })
  })
}

async function createIncidentForFailureStreak(prisma, monitor, check, failureCount) {
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.incident.findFirst({
        where: activeIncidentWhere(monitor),
        select: { id: true },
      })
      if (existing) return false

      const incident = await tx.incident.create({
        data: {
          workspaceId: monitor.workspaceId,
          monitorId: monitor.id,
          title: `Monitor ${monitor.name} is failing`,
          severity: 'MEDIUM',
          status: 'OPEN',
        },
        select: { id: true },
      })

      await tx.incidentEvent.create({
        data: {
          workspaceId: monitor.workspaceId,
          incidentId: incident.id,
          type: 'OPENED',
          message: `Monitor failed ${failureCount} consecutive checks.`,
          metadata: {
            monitorId: monitor.id,
            failureCount,
            failureThreshold: monitor.failureThreshold,
            latestCheckId: check.id,
            checkStatus: check.status,
            failureCode: check.failureCode,
            responseStatusCode: check.responseStatusCode,
          },
        },
      })
      await createIncidentNotificationOutbox(tx, {
        workspaceId: monitor.workspaceId,
        incidentId: incident.id,
        incidentEventType: 'OPENED',
      })
      return true
    })
  } catch (error) {
    if (error?.code !== 'P2002') throw error

    // The partial unique index is the final arbiter if another creator wins
    // after our transactional active-incident lookup.
    const existing = await prisma.incident.findFirst({
      where: activeIncidentWhere(monitor),
      select: { id: true },
    })
    if (existing) return false
    throw error
  }
}

export function createMonitorCheckProcessor({
  prisma,
  redis,
  checker,
  logger,
  now = () => new Date(),
  monotonicNow = () => performance.now(),
  createToken = () => randomBytes(32).toString('hex'),
}) {
  return async function processMonitorJob(job) {
    const monitorId = job?.data?.monitorId
    if (job?.name !== 'monitor.check' || typeof monitorId !== 'string' || !UUID_PATTERN.test(monitorId)
      || typeof job?.id !== 'string' || job.id.length === 0) {
      throw new Error('Invalid monitor job payload')
    }
    const executionId = monitorCheckExecutionId(monitorId, job.id)

    const monitorQuery = {
      where: { id: monitorId },
      select: {
        id: true,
        name: true,
        workspaceId: true,
        targetUrl: true,
        timeoutSeconds: true,
        failureThreshold: true,
        recoveryThreshold: true,
        status: true,
      },
    }
    const initialMonitor = await prisma.monitor.findUnique(monitorQuery)
    if (!initialMonitor) return { skipped: true, reason: 'monitor_missing' }

    async function loadExistingCheck(monitor) {
      const check = await prisma.monitorCheck.findUnique({
        where: { executionId },
        select: {
          id: true,
          executionId: true,
          monitorId: true,
          workspaceId: true,
          status: true,
          completedAt: true,
          failureCode: true,
          responseStatusCode: true,
        },
      })
      if (!check) return null
      if (check.monitorId !== monitor.id || check.workspaceId !== monitor.workspaceId || check.executionId !== executionId) {
        throw new Error('Monitor check execution identity collision')
      }
      return check
    }

    const initiallyPersistedCheck = initialMonitor.status === 'ACTIVE'
      ? null
      : await loadExistingCheck(initialMonitor)
    if (initialMonitor.status !== 'ACTIVE' && !initiallyPersistedCheck) {
      return { skipped: true, reason: 'monitor_inactive' }
    }

    const lockKey = `${LOCK_KEY_PREFIX}${monitorId}`
    const token = `${executionId}:${createToken()}`
    let leaseTtlMs = lockTtlFor(initialMonitor)
    const acquired = await redis.set(lockKey, token, 'PX', leaseTtlMs, 'NX')
    if (acquired !== 'OK') {
      const lockOwner = await redis.get(lockKey)
      if (typeof lockOwner === 'string' && lockOwner.startsWith(`${executionId}:`)) {
        // A duplicate delivery of this same BullMQ tick must remain retryable;
        // returning success here could complete the job before its owner fails.
        throw new Error('Monitor check job is already in progress')
      }
      return { skipped: true, reason: 'check_already_running' }
    }

    try {
      const monitor = await prisma.monitor.findUnique(monitorQuery)

      if (!monitor) return { skipped: true, reason: 'monitor_missing' }

      // A retry after a persisted check must replay threshold and incident
      // reconciliation, even if the monitor has since been paused.
      let check = await loadExistingCheck(monitor)
      if (monitor.status !== 'ACTIVE' && !check) return { skipped: true, reason: 'monitor_inactive' }

      const requiredLeaseTtlMs = lockTtlFor(monitor)
      if (requiredLeaseTtlMs > leaseTtlMs) {
        const extended = await redis.eval(EXTEND_LOCK_SCRIPT, 1, lockKey, token, requiredLeaseTtlMs)
        if (Number(extended) !== 1) return { skipped: true, reason: 'check_lock_lost' }
        leaseTtlMs = requiredLeaseTtlMs
      }

      if (!check) {
        const checkedAt = now()
        const startedAt = monotonicNow()
        const outcome = hasValidTimeout(monitor)
          ? await checker(monitor.targetUrl, monitor.timeoutSeconds * 1_000)
          : { status: 'FAILED', responseStatusCode: null, failureCode: MonitorFailureCode.INVALID_CONFIGURATION }
        const completedAt = now()
        const latencyMs = Math.max(0, Math.round(monotonicNow() - startedAt))

        try {
          check = await prisma.monitorCheck.create({
            data: {
              executionId,
              workspaceId: monitor.workspaceId,
              monitorId: monitor.id,
              status: outcome.status,
              checkedAt,
              completedAt,
              latencyMs,
              responseStatusCode: outcome.responseStatusCode,
              failureCode: outcome.failureCode,
            },
            select: {
              id: true,
              executionId: true,
              monitorId: true,
              workspaceId: true,
              status: true,
              completedAt: true,
              failureCode: true,
              responseStatusCode: true,
            },
          })
        } catch (error) {
          if (error?.code !== 'P2002') throw error
          // Another worker may have won the unique insert after both had
          // observed no row. Reuse its persisted outcome and reconcile it.
          check = await loadExistingCheck(monitor)
          if (!check) throw error
        }
      }

      if (FAILURE_STATUSES.has(check.status) && await hasFailureStreak(prisma, monitor)) {
        await createIncidentForFailureStreak(prisma, monitor, {
          id: check.id,
          status: check.status,
          failureCode: check.failureCode,
          responseStatusCode: check.responseStatusCode,
        }, monitor.failureThreshold)
      }

      if (check.status === 'SUCCEEDED' && await hasRecoveryStreak(prisma, monitor)) {
        await resolveIncidentForRecoveryStreak(prisma, monitor, {
          id: check.id,
          completedAt: check.completedAt,
        }, monitor.recoveryThreshold)
      }

      return { checkId: check.id, status: check.status }
    } finally {
      try {
        await redis.eval(RELEASE_LOCK_SCRIPT, 1, lockKey, token)
      } catch (error) {
        logger.error({ errorName: error?.name, errorCode: error?.code }, 'Monitor lock release failed')
      }
    }
  }
}
