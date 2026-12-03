export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'The requested API route was not found.',
      requestId: req.id,
    },
  })
}
