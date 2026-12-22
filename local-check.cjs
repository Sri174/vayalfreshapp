const {mkdtempSync,existsSync}=require("node:fs")
const {tmpdir}=require("node:os")
const {join}=require("node:path")
const assert=require("node:assert/strict")
async function test(){
process.chdir(mkdtempSync(join(tmpdir(),"vayal-check-")))
const server=await require("./local.cjs")
try{
const post=async(path,body,cookie="")=>fetch("http://127.0.0.1:3001/"+path,{method:"POST",headers:{"Content-Type":"application/json","x-vayal":"1",cookie},body:JSON.stringify(body)})
const phone="9000000033"
const r=await post("challenge",{phone,purpose:"register"})
assert.equal((await r.json()).local,true)
const created=await post("account",{action:"register",phone,code:"246810",password:"only-for-this-check"})
assert.equal(created.status,201)
const cookie=created.headers.get("set-cookie").split(";")[0]
const profile=await post("market-api",{action:"profile",name:"Local customer"},cookie)
assert.equal((await profile.json()).profile.name,"Local customer")
assert(existsSync("vayal-local.sqlite"))
assert(!existsSync("vayal.sqlite"))
console.log("Local OTP, registration, authenticated profile and database isolation passed")
}finally{await server.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
