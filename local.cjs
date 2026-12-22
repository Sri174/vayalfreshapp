require("dotenv/config")
if(process.env.NODE_ENV==="production")throw Error("Local mode unavailable in production")
process.env.NODE_ENV="development"
process.env.VAYAL_DB="vayal-local.sqlite"
process.env.VAYAL_TEST_OTP="1"
require("./keys.cjs");const fs=require("node:fs");if(!fs.existsSync(".local-vault.key"))fs.writeFileSync(".local-vault.key",require("node:crypto").randomBytes(32).toString("hex"),{flag:"wx",mode:0o600});process.env.VAYAL_VAULT_KEY=fs.readFileSync(".local-vault.key","utf8").trim()
console.log("Local test database only. Request a code and use 246810.")
module.exports=require("./dist/main").create().then(app=>app.listen(3001,"127.0.0.1"))

 

