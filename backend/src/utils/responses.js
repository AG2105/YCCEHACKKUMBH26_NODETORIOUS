export function sendSuccess(req, res, data, status = 200) {
  return res.status(status).json({ success: true, data, requestId: req.id });
}
