const assert=require("node:assert/strict")
const http=require("node:http")
process.env.VAYAL_DB=":memory:"
const next=require("next")({dev:false,dir:"apps/web"})
async function run(){
const app=await require("./dist/main").create()
const web=http.createServer(next.getRequestHandler())
try{
await app.listen(3001,"127.0.0.1")
await next.prepare()
await new Promise((resolve,reject)=>web.once("error",reject).listen(0,"127.0.0.1",resolve))
const url="http://127.0.0.1:"+web.address().port
for(const path of ["/","/shop","/staff","/admin","/farmer","/areas/641001"]){
const response=await fetch(url+path)
assert.equal(response.status,200,path)
await response.text()
}
let code;require("./dist/identity").sms.send=async(_,value)=>{code=value};await fetch(url+"/challenge",{method:"POST",headers:{"Content-Type":"application/json","x-vayal":"1"},body:JSON.stringify({phone:"9876543210",purpose:"register"})}); const r=await fetch(url+"/account",{method:"POST",headers:{"Content-Type":"application/json","x-vayal":"1"},body:JSON.stringify({action:"register",code,phone:"9876543210",password:"test-only-passphrase"})})
assert.equal(r.status,201)
const shop=await fetch(url+"/market-api",{headers:{Cookie:r.headers.get("set-cookie").split(";")[0]}})
assert.equal(shop.status,200)
assert.deepEqual((await shop.json()).stock,[])
console.log("Web routes and session proxy passed")
}finally{web.close();await next.close();await app.close()}
}
run().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1)})

