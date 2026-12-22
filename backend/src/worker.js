import { Hono } from 'hono'
import { createApi } from './routes/api.js'

const app=new Hono()
app.route('/api',createApi())
app.notFound(c=>c.json({success:false,error:{code:'NOT_FOUND',message:'Route not found'}},404))
app.onError((error,c)=>{
  if(error instanceof SyntaxError) return c.json({success:false,error:{code:'BAD_JSON',message:'Request body must be valid JSON'}},400)
  return c.json({success:false,error:{code:'INTERNAL_ERROR',message:'The request could not be completed'}},500)
})
export default app
