import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import Database from "better-sqlite3";
import crypto from "node:crypto";
import { mkdirSync, writeFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app=express(), root=path.dirname(fileURLToPath(import.meta.url));
const dbFile=process.env.DB_FILE || path.join(root,"data/juwairia.sqlite");
if(dbFile!==":memory:")mkdirSync(path.dirname(path.resolve(dbFile)),{recursive:true});
const db=new Database(dbFile);
const port=Number(process.env.PORT||3000);
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,category TEXT NOT NULL,price INTEGER NOT NULL,description TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,customer_name TEXT NOT NULL,phone TEXT NOT NULL,address TEXT NOT NULL,payment_method TEXT NOT NULL,status TEXT NOT NULL,total INTEGER NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_items(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT NOT NULL REFERENCES orders(id),product_id INTEGER NOT NULL,name TEXT NOT NULL,unit_price INTEGER NOT NULL,quantity INTEGER NOT NULL);
`);
const seed=[[1,"Nile Drop Necklace","Necklaces",2450,"18k gold-plated sterling silver, 42 cm"],[2,"Cartouche Pendant","Necklaces",3200,"Sterling silver, hand-engraved"],[3,"Lotus Statement Collar","Necklaces",5900,"Gold-plated brass, adjustable"],[4,"Scarab Studs","Earrings",1350,"Sterling silver, 8 mm"],[5,"Hoop Reverie","Earrings",1850,"18k gold-plated silver, 25 mm"],[6,"Ankh Drop Earrings","Earrings",2750,"Gold-plated silver, freshwater pearl"],[7,"Sphinx Signet Ring","Rings",2900,"Sterling silver, sizes 5–9"],[8,"Thin Band Trio","Rings",1650,"Gold-plated silver, set of three"],[9,"Heartline Ring","Rings",1950,"Sterling silver, rose quartz"],[10,"Papyrus Cuff","Bracelets",3400,"Gold-plated brass, adjustable"],[11,"Sunline Chain Bracelet","Bracelets",1550,"18k gold-plated silver, 18 cm"],[12,"Eye of Horus Set","Sets",4800,"Necklace and earrings, sterling silver"]];
const count=db.prepare("SELECT COUNT(*) n FROM products").get().n;
for(const [col,def] of [["image_url","TEXT"],["video_url","TEXT"],["compare_price","INTEGER"],["stock","INTEGER NOT NULL DEFAULT 0"]]){try{db.exec("ALTER TABLE products ADD COLUMN "+col+" "+def)}catch(e){if(!String(e.message).includes("duplicate column"))throw e;}}
if(!count){const insert=db.prepare("INSERT INTO products(id,name,category,price,description) VALUES(?,?,?,?,?)");const tx=db.transaction(rows=>rows.forEach(p=>insert.run(...p)));tx(seed);}
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:"75mb"}));
const uploadDir=path.join(root,"uploads");mkdirSync(uploadDir,{recursive:true});
app.use("/api",rateLimit({windowMs:15*60*1000,limit:120,standardHeaders:"draft-7",legacyHeaders:false}));
const productList=()=>db.prepare("SELECT id,name,category,price,description,image_url,video_url,compare_price,stock FROM products WHERE active=1 ORDER BY id").all();
const admin=(req,res,next)=>{if(process.env.NODE_ENV!=="production")return next();const token=process.env.ADMIN_TOKEN, supplied=Buffer.from(req.get("authorization")||""), expected=Buffer.from("Bearer "+(token||""));if(!token||supplied.length!==expected.length||!crypto.timingSafeEqual(supplied,expected))return res.status(401).json({error:"Unauthorized"});next();};
app.get("/api/health",(_req,res)=>res.json({ok:true,service:"JUWAIRIA Store API"}));
app.get("/api/products",(_req,res)=>res.json({products:productList(),currency:"EGP"}));

db.prepare("INSERT OR IGNORE INTO categories(name) SELECT DISTINCT category FROM products WHERE trim(category)<>''").run();
app.get("/api/admin/categories",admin,(_req,res)=>res.json({categories:db.prepare("SELECT c.id,c.name,c.active,COUNT(p.id) product_count FROM categories c LEFT JOIN products p ON p.category=c.name GROUP BY c.id ORDER BY c.name COLLATE NOCASE").all()}));
app.post("/api/admin/categories",admin,(req,res)=>{const name=typeof req.body?.name==="string"?req.body.name.trim():"";if(!name||name.length>60)return res.status(400).json({error:"Enter a category name (max 60 characters)."});try{const r=db.prepare("INSERT INTO categories(name) VALUES(?)").run(name);res.status(201).json({id:r.lastInsertRowid,name});}catch(e){if(String(e.message).includes("UNIQUE"))return res.status(409).json({error:"This category already exists."});throw e;}});
app.patch("/api/admin/categories/:id",admin,(req,res)=>{const name=typeof req.body?.name==="string"?req.body.name.trim():"";if(!name||name.length>60)return res.status(400).json({error:"Enter a category name (max 60 characters)."});const current=db.prepare("SELECT name FROM categories WHERE id=?").get(req.params.id);if(!current)return res.status(404).json({error:"Category not found."});try{const tx=db.transaction(()=>{db.prepare("UPDATE categories SET name=? WHERE id=?").run(name,req.params.id);db.prepare("UPDATE products SET category=? WHERE category=?").run(name,current.name);});tx();res.json({ok:true});}catch(e){if(String(e.message).includes("UNIQUE"))return res.status(409).json({error:"This category already exists."});throw e;}});
app.delete("/api/admin/categories/:id",admin,(req,res)=>{const c=db.prepare("SELECT name FROM categories WHERE id=?").get(req.params.id);if(!c)return res.status(404).json({error:"Category not found."});const n=db.prepare("SELECT COUNT(*) n FROM products WHERE category=?").get(c.name).n;if(n)return res.status(409).json({error:"Move or reassign the products in this category before deleting it."});db.prepare("DELETE FROM categories WHERE id=?").run(req.params.id);res.json({ok:true});});
app.patch("/api/admin/inventory/:id",admin,(req,res)=>{const stock=Number(req.body?.stock);if(!Number.isSafeInteger(stock)||stock<0)return res.status(400).json({error:"Stock must be a whole number greater than or equal to zero."});const r=db.prepare("UPDATE products SET stock=? WHERE id=?").run(stock,req.params.id);if(!r.changes)return res.status(404).json({error:"Product not found."});res.json({ok:true,stock});});

app.post("/api/orders",(req,res)=>{
 const {customer,items,paymentMethod}=req.body||{};
 if(!customer||typeof customer.name!=="string"||!customer.name.trim()||!/^01[0-9]{9}$/.test(customer.phone||"")||typeof customer.address!=="string"||!customer.address.trim())return res.status(400).json({error:"Enter your name, valid Egyptian mobile number, and delivery address."});
 if(!Array.isArray(items)||!items.length||items.length>30||items.some(x=>!Number.isInteger(Number(x.productId))||!Number.isInteger(Number(x.quantity))||Number(x.quantity)<1||Number(x.quantity)>20))return res.status(400).json({error:"Your cart is invalid."});
 if(!["cod","instapay"].includes(paymentMethod))return res.status(400).json({error:"Payment method is not enabled."});
 const ids=[...new Set(items.map(x=>Number(x.productId)))], products=db.prepare("SELECT id,name,price FROM products WHERE active=1 AND id IN ("+ids.map(()=>"?").join(",")+")").all(...ids);
 if(products.length!==ids.length)return res.status(400).json({error:"One or more products are unavailable."});
 const byId=new Map(products.map(p=>[p.id,p]));const lines=items.map(x=>({p:byId.get(Number(x.productId)),q:Number(x.quantity)}));
 const total=lines.reduce((s,x)=>s+x.p.price*x.q,0);const id="JW-"+crypto.randomBytes(5).toString("hex").toUpperCase();
 const save=db.transaction(()=>{
  db.prepare("INSERT INTO orders(id,customer_name,phone,address,payment_method,status,total,created_at) VALUES(?,?,?,?,?,?,?,?)").run(id,customer.name.trim(),customer.phone,customer.address.trim(),paymentMethod,"pending",total,new Date().toISOString());
  const add=db.prepare("INSERT INTO order_items(order_id,product_id,name,unit_price,quantity) VALUES(?,?,?,?,?)");
  for(const x of lines)add.run(id,x.p.id,x.p.name,x.p.price,x.q);
 });save();
 res.status(201).json({orderId:id,status:"pending",total,currency:"EGP",message:"Order received. The store will contact you to confirm it."});
});
app.get("/api/admin/products",admin,(_req,res)=>res.json({products:db.prepare("SELECT id,name,category,price,description,active,image_url,video_url,compare_price,stock FROM products ORDER BY id DESC").all()}));
const mediaTypes={"image/png":{ext:"png",kind:"image",max:8*1024*1024},"image/jpeg":{ext:"jpg",kind:"image",max:8*1024*1024},"image/webp":{ext:"webp",kind:"image",max:8*1024*1024},"video/mp4":{ext:"mp4",kind:"video",max:50*1024*1024},"video/webm":{ext:"webm",kind:"video",max:50*1024*1024}};
app.post("/api/admin/upload",admin,(req,res)=>{
 const {data,mime}=req.body||{},type=mediaTypes[mime];
 if(typeof data!=="string"||!type||!data.startsWith("data:"+mime+";base64,"))return res.status(400).json({error:"Choose PNG/JPG/WEBP images or MP4/WEBM videos."});
 const raw=Buffer.from(data.split(",")[1],"base64");if(!raw.length||raw.length>type.max)return res.status(400).json({error:type.kind==="image"?"Image limit is 8 MB.":"Video limit is 50 MB."});
 const name=crypto.randomBytes(16).toString("hex")+"."+type.ext;writeFileSync(path.join(uploadDir,name),raw);res.status(201).json({url:"/uploads/"+name,type:type.kind,name,size:raw.length});
});
app.get("/api/admin/media",admin,(_req,res)=>{
 const media=readdirSync(uploadDir).filter(n=>/\.(png|jpg|jpeg|webp|mp4|webm)$/i.test(n)).map(name=>{const st=statSync(path.join(uploadDir,name));return {name,url:"/uploads/"+name,type:/\.(mp4|webm)$/i.test(name)?"video":"image",size:st.size,created_at:st.mtime.toISOString()}}).sort((x,y)=>y.created_at.localeCompare(x.created_at));
 res.json({media});
});
app.post("/api/admin/products",admin,(req,res)=>{
 const {name,category,price,description="",image_url=null,video_url=null,compare_price=null,stock=0}=req.body||{};
 if(typeof name!=="string"||!name.trim()||typeof category!=="string"||!category.trim()||!Number.isSafeInteger(Number(price))||Number(price)<0||typeof description!=="string")return res.status(400).json({error:"Enter a product name, category, valid price, and description."});
 const r=db.prepare("INSERT INTO products(name,category,price,description,active,image_url,video_url,compare_price,stock) VALUES(?,?,?,?,1,?,?,?,?)").run(name.trim(),category.trim(),Number(price),description.trim(),image_url,video_url,compare_price===null?null:Number(compare_price),Math.max(0,Number(stock)||0));
 res.status(201).json({id:r.lastInsertRowid});
});
app.patch("/api/admin/products/:id",admin,(req,res)=>{
 const {name,category,price,description,active,image_url=null,video_url=null,compare_price=null,stock=0}=req.body||{};
 if(typeof name!=="string"||!name.trim()||typeof category!=="string"||!category.trim()||!Number.isSafeInteger(Number(price))||Number(price)<0||typeof description!=="string"||![0,1,false,true].includes(active))return res.status(400).json({error:"Invalid product data."});
 const r=db.prepare("UPDATE products SET name=?,category=?,price=?,description=?,active=?,image_url=?,video_url=?,compare_price=?,stock=? WHERE id=?").run(name.trim(),category.trim(),Number(price),description.trim(),active?1:0,image_url,video_url,compare_price===null?null:Number(compare_price),Math.max(0,Number(stock)||0),req.params.id);
 if(!r.changes)return res.status(404).json({error:"Product not found."});
 res.json({ok:true});
});
app.get("/api/admin/orders",admin,(_req,res)=>{
 const orders=db.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 500").all();
 const items=db.prepare("SELECT * FROM order_items WHERE order_id=?");
 res.json({orders:orders.map(o=>({...o,items:items.all(o.id)}))});
});
app.patch("/api/admin/orders/:id",admin,(req,res)=>{
 const allowed=["pending","confirmed","processing","shipped","completed","cancelled"];
 if(!allowed.includes(req.body?.status))return res.status(400).json({error:"Invalid order status."});
 const r=db.prepare("UPDATE orders SET status=? WHERE id=?").run(req.body.status,req.params.id);
 if(!r.changes)return res.status(404).json({error:"Order not found."});
 res.json({ok:true});
});
app.use(express.static(root));
app.get("*",(_req,res)=>res.sendFile(path.join(root,"index.html")));
const host=process.env.NODE_ENV==="production"?"0.0.0.0":"127.0.0.1";
app.listen(port,host,()=>console.log("JUWAIRIA running at http://localhost:"+port+" ("+(process.env.NODE_ENV==="production"?"production":"local-only admin access")+")"));
