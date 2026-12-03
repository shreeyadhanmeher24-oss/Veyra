export class ApiError extends Error {
  constructor(statusCode, code, message, options = {}) {
    super(message, options)
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.code = code
    this.expose = statusCode < 500
  }
}

export class RequestValidationError extends ApiError {
  constructor(issues) {
    super(400, 'VALIDATION_ERROR', 'Request validation failed')
    this.name = 'RequestValidationError'
    this.issues = issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }))
  }
}
