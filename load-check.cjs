const assert=require("node:assert/strict")
process.env.VAYAL_DB=":memory:"
async function run(){
const app=await require("./dist/main").create()
try{
await app.listen(0,"127.0.0.1")
const url=await app.getUrl()
const samples=[]
const start=performance.now()
await Promise.all(Array.from({length:16},async()=>{
for(let n=0;n<30;n++){
const before=performance.now()
const response=await fetch(url+["/areas/641001","/catalog","/health/ready"][n%3])
assert.equal(response.status,200)
await response.json()
samples.push(performance.now()-before)
}
}))
samples.sort((a,b)=>a-b)
assert.equal(samples.length,480)
console.log(JSON.stringify({requests:samples.length,clients:16,elapsedMs:Math.round(performance.now()-start),p95ms:Math.ceil(samples[455]),maxMs:Math.ceil(samples.at(-1))}))
}finally{await app.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
