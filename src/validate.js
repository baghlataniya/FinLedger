export function validTransfer(body, key) {
  return typeof key === 'string' && key.length > 0 && key.length <= 128 && typeof body?.sender === 'string' && typeof body?.recipient === 'string' && body.sender !== body.recipient && Number.isSafeInteger(body.amount) && body.amount > 0;
}
