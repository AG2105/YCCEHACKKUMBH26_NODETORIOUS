import { BoundedCache } from '../../clients/http.js';
// Per-process/IP protection. Shared gateway limiting is required for replicated deployments.
export function authRateLimit() {
 const buckets=new BoundedCache(10000,600000);
 return (req,res,next)=>{
  const now=Date.now(),key=req.ip,old=buckets.get(key),entry=old&&old.until>now?old:{count:0,until:now+600000};
  entry.count++;buckets.set(key,entry);
  if(entry.count>30){res.set('Retry-After',String(Math.ceil((entry.until-now)/1000)));const error=new Error('Rate limited');error.status=429;return next(error);}
  next();
 };
}
