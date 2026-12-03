export const MONITOR_QUEUE_NAME = 'veyra-monitor-checks'
export const MONITOR_SCHEDULER_PREFIX = 'monitor-check:'
export const MONITOR_CHECK_JOB_NAME = 'monitor.check'
export const MONITOR_CHECK_ATTEMPTS = 5
export const MONITOR_CHECK_BACKOFF_MS = 1_000

export function monitorSchedulerId(monitorId) {
  return `${MONITOR_SCHEDULER_PREFIX}${monitorId}`
}

export function createMonitorScheduleReconciler({ prisma, queue, logger }) {
  return {
    async reconcile() {
      const activeMonitors = await prisma.monitor.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, checkIntervalSeconds: true },
      })
      const existingSchedulers = await queue.getJobSchedulers(0, -1, false)
      const existingById = new Map(existingSchedulers.map((scheduler) => [scheduler?.key, scheduler]))
      const activeSchedulerIds = new Set()

      for (const monitor of activeMonitors) {
        if (!Number.isInteger(monitor.checkIntervalSeconds) || monitor.checkIntervalSeconds < 1) {
          throw new Error('Active monitor has an invalid check interval')
        }

        const schedulerId = monitorSchedulerId(monitor.id)
        activeSchedulerIds.add(schedulerId)
        const every = monitor.checkIntervalSeconds * 1_000
        const existing = existingById.get(schedulerId)
        const existingMonitorId = existing?.template?.data?.monitorId
        const existingOptions = existing?.template?.opts
        const isCurrent = existing?.every === every
          && existing?.name === MONITOR_CHECK_JOB_NAME
          && existingMonitorId === monitor.id
          && existingOptions?.attempts === MONITOR_CHECK_ATTEMPTS
          && existingOptions?.backoff?.type === 'exponential'
          && existingOptions?.backoff?.delay === MONITOR_CHECK_BACKOFF_MS

        if (!isCurrent) {
          await queue.upsertJobScheduler(
            schedulerId,
            { every },
            {
              name: MONITOR_CHECK_JOB_NAME,
              data: { monitorId: monitor.id },
              opts: {
                attempts: MONITOR_CHECK_ATTEMPTS,
                backoff: { type: 'exponential', delay: MONITOR_CHECK_BACKOFF_MS },
              },
            },
          )
        }
      }

      let removedCount = 0

      for (const scheduler of existingSchedulers) {
        const schedulerId = scheduler?.key
        if (schedulerId?.startsWith(MONITOR_SCHEDULER_PREFIX) && !activeSchedulerIds.has(schedulerId)) {
          if (await queue.removeJobScheduler(schedulerId)) removedCount += 1
        }
      }

      logger.info({ activeCount: activeMonitors.length, removedCount }, 'Monitor schedules reconciled')
      return { activeCount: activeMonitors.length, removedCount }
    },
  }
}
