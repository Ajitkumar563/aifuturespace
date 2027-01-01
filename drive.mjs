import {readFileSync} from 'node:fs'
import {sign} from 'node:crypto'

export function driveClient(path, files) {
  const key=JSON.parse(readFileSync(path,'utf8'))
  const endpoint='https://oauth2.googleapis.com/token'
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
  async function token(){
    const iat=Math.floor(Date.now()/1000)
    const payload=encode({alg:'RS256',typ:'JWT'})+'.'+encode({
      iss:key.client_email,scope:'https://www.googleapis.com/auth/drive',
      aud:endpoint,iat,exp:iat+900
    })
    const assertion=payload+'.'+sign('sha256',Buffer.from(payload),key.private_key).toString('base64url')
    const response=await fetch(endpoint,{method:'POST',body:new URLSearchParams({
      grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion
    }),signal:AbortSignal.timeout(10000)})
    const {access_token}=await response.json()
    if(!response.ok || !access_token)throw Error('Drive authentication failed')
    return access_token
  }
  return async function drive(sku,email){
    const id=files[sku]
    if(!/^[a-zA-Z0-9_-]+$/.test(id||''))throw Error('Invalid file ID')
    const headers={Authorization:'Bearer '+await token(),'Content-Type':'application/json'}
    async function request(suffix,options={}){
      const r=await fetch('https://www.googleapis.com/drive/v3/files/'+id+suffix,
        {headers,signal:AbortSignal.timeout(12000),...options})
      if(!r.ok)throw Error('Drive request failed: '+r.status)
      return r.json()
    }
    const info=await request('?fields=mimeType,trashed,capabilities(canShare)')
    if(info.trashed || info.mimeType!=='application/pdf' || !info.capabilities?.canShare)
      throw Error('Check PDF and sharing permissions')
    let page='',existing=false
    do{
      const result=await request('/permissions?pageSize=100&fields=nextPageToken,permissions(type,emailAddress)'+
        (page?'&pageToken='+encodeURIComponent(page):''))
      for(const p of result.permissions){
        if(p.type!=='user')throw Error('PDF must be restricted to individual accounts')
        if(email && p.emailAddress?.toLowerCase()===email)existing=true
      }
      page=result.nextPageToken
    }while(page)
    if(email && !existing)await request('/permissions?sendNotificationEmail=true',{
      method:'POST',body:JSON.stringify({type:'user',role:'reader',emailAddress:email})
    })
  }
}
