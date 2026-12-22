import { Hono } from 'hono'

const app = new Hono()

app.get('/api/health', (c) => {
  return c.json({
    success: true,
    message: 'ZHSF Call Centre API is running',
    application: 'Mfumo wa Taarifa za Kituo cha Simu',
    timestamp: new Date().toISOString(),
  })
})

export default app
