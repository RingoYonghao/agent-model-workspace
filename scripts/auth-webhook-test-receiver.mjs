import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.AUTH_WEBHOOK_TEST_PORT || 38089)
const secret = process.env.YUDAO_SECURITY_ALERTS_WEBHOOK_SECRET || ''
const output = path.resolve(root, process.env.AUTH_WEBHOOK_TEST_OUTPUT || 'logs/auth-webhook-test.jsonl')
fs.mkdirSync(path.dirname(output), { recursive: true })

const server = http.createServer((request, response) => {
  const chunks = []
  request.on('data', (chunk) => chunks.push(chunk))
  request.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8')
    const expected = secret
      ? `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`
      : null
    const actual = request.headers['x-hlw-signature'] || null
    const signatureValid = expected === null ? null : actual === expected
    const record = {
      receivedAt: new Date().toISOString(),
      method: request.method,
      path: request.url,
      alertType: request.headers['x-hlw-alert-type'] || null,
      signatureValid,
      body,
    }
    fs.appendFileSync(output, `${JSON.stringify(record)}\n`, 'utf8')
    if (request.method === 'HEAD') {
      response.writeHead(signatureValid === false ? 401 : 200)
    } else {
      response.writeHead(signatureValid === false ? 401 : 200, { 'Content-Type': 'application/json' })
      response.end('{"ok":true}')
    }
  })
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Auth webhook receiver listening on http://127.0.0.1:${port}/security-alert/`)
})
