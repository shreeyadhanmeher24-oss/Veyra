import { RequestValidationError } from '../utils/ApiError.js'

const requestParts = ['body', 'params', 'query']

export function validateRequest(schemas) {
  return (req, _res, next) => {
    const validated = { ...req.validated }

    for (const part of requestParts) {
      const schema = schemas[part]
      if (!schema) continue

      const result = schema.safeParse(req[part])
      if (!result.success) return next(new RequestValidationError(result.error.issues))
      validated[part] = result.data
    }

    req.validated = validated
    return next()
  }
}
