const {open,atomic}=require("./dist/database")
if(process.env.NODE_ENV==="production")throw Error("No sample data in production")
const db=open("vayal-local.sqlite")
try{
atomic(db,()=>{
if(db.prepare("SELECT 1 FROM offers").get())throw Error("Sample setup only runs before the first offer. Existing offers were preserved.")
db.exec("INSERT OR IGNORE INTO areas(pin,enabled,fee,slot) VALUES('641001',1,15,'Morning|Evening')")
for(const [crop,category,unit,cost,retail] of [
["Tomato","Vegetables","kg",25,40],["Coriander","Greens","bunch",8,12],["Banana","Fruit","piece",4,6],["Carrot","Vegetables","kg",40,60],["Spinach","Greens","bunch",10,16],["Ginger","Vegetables","pack",14,22]]){
const id=db.prepare("INSERT INTO offers(crop,kg,price,status) VALUES(?,20,?,'Approved')").run(crop,cost).lastInsertRowid
db.prepare("INSERT INTO stock(id,available,received,rate,expires,grade) VALUES(?,20,20,?,date('now','+7 days'),'A')").run(id,retail)
db.prepare("INSERT INTO catalogue VALUES(?,?,?,?,?,?,?,?,?)").run(id,category,"Local test listing",unit,"","",0,0,1)
}
})
console.log("Added six sample batches to vayal-local.sqlite. Test PIN 641001.")
}finally{db.close()}
