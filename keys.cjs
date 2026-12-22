require("dotenv/config");if(process.env.NODE_ENV!=="production"){const fs=require("node:fs")
const key=()=>require("node:crypto").randomBytes(18).toString("base64url")
if(!fs.existsSync(".portal.env"))fs.writeFileSync(".portal.env","FARMER_KEY="+key()+"\nADMIN_KEY="+key()+"\n",{flag:"wx",mode:0o600})
if(!/^SUPERADMIN_KEY=/m.test(fs.readFileSync(".portal.env","utf8")))fs.appendFileSync(".portal.env","\nSUPERADMIN_KEY="+key()+"\n")
if(require.main===module)console.log(fs.readFileSync(".portal.env","utf8"))
}
