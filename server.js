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
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,name_ar TEXT NOT NULL DEFAULT '',category TEXT NOT NULL,price INTEGER NOT NULL,description TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,customer_name TEXT NOT NULL,phone TEXT NOT NULL,address TEXT NOT NULL,payment_method TEXT NOT NULL,status TEXT NOT NULL,total INTEGER NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_items(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT NOT NULL REFERENCES orders(id),product_id INTEGER NOT NULL,name TEXT NOT NULL,unit_price INTEGER NOT NULL,quantity INTEGER NOT NULL);
`);
try{db.exec("ALTER TABLE products ADD COLUMN name_ar TEXT NOT NULL DEFAULT ''")}catch(e){if(!String(e.message).includes("duplicate column"))throw e;}
db.exec(`CREATE TABLE IF NOT EXISTS finance_entries(id INTEGER PRIMARY KEY AUTOINCREMENT,entry_type TEXT NOT NULL CHECK(entry_type IN ('expense','capital')),amount REAL NOT NULL CHECK(amount>0),description TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
for(const [col,def] of [["category","TEXT NOT NULL DEFAULT 'Other'"],["payment_method","TEXT NOT NULL DEFAULT 'Other'"],["expense_date","TEXT"]]){try{db.exec("ALTER TABLE finance_entries ADD COLUMN "+col+" "+def)}catch(e){if(!String(e.message).includes("duplicate column"))throw e;}}
db.exec("UPDATE finance_entries SET expense_date=substr(created_at,1,10) WHERE expense_date IS NULL");


db.exec(`CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,phone TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY AUTOINCREMENT,supplier_id INTEGER NOT NULL REFERENCES suppliers(id),reference TEXT NOT NULL DEFAULT '',total REAL NOT NULL CHECK(total>0),paid REAL NOT NULL DEFAULT 0 CHECK(paid>=0),purchase_date TEXT NOT NULL DEFAULT CURRENT_DATE,notes TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
db.exec(`CREATE TABLE IF NOT EXISTS purchase_items(id INTEGER PRIMARY KEY AUTOINCREMENT,purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,product_id INTEGER NOT NULL REFERENCES products(id),product_name TEXT NOT NULL,quantity INTEGER NOT NULL CHECK(quantity>0),unit_cost REAL NOT NULL CHECK(unit_cost>=0),line_total REAL NOT NULL CHECK(line_total>=0));`);
db.exec(`CREATE TABLE IF NOT EXISTS returns(id INTEGER PRIMARY KEY AUTOINCREMENT,product_id INTEGER NOT NULL REFERENCES products(id),product_name TEXT NOT NULL,return_date TEXT NOT NULL,quantity INTEGER NOT NULL CHECK(quantity>0),reason TEXT NOT NULL,refund REAL NOT NULL DEFAULT 0 CHECK(refund>=0),restocked INTEGER NOT NULL DEFAULT 0 CHECK(restocked IN (0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
db.exec("CREATE TABLE IF NOT EXISTS stock_adjustments(id INTEGER PRIMARY KEY AUTOINCREMENT,product_id INTEGER NOT NULL REFERENCES products(id),product_name TEXT NOT NULL,adjustment_date TEXT NOT NULL,type TEXT NOT NULL CHECK(type IN ('Damage','Gift','Adjustment','Gift Return')),quantity_delta INTEGER NOT NULL CHECK(quantity_delta<>0),notes TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);");
db.exec(`CREATE TABLE IF NOT EXISTS store_content(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT ''); CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,code TEXT NOT NULL UNIQUE,discount_type TEXT NOT NULL,discount_value REAL NOT NULL,starts_at TEXT,ends_at TEXT,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
const seed=[[1,"Nile Drop Necklace","Necklaces",2450,"18k gold-plated sterling silver, 42 cm"],[2,"Cartouche Pendant","Necklaces",3200,"Sterling silver, hand-engraved"],[3,"Lotus Statement Collar","Necklaces",5900,"Gold-plated brass, adjustable"],[4,"Scarab Studs","Earrings",1350,"Sterling silver, 8 mm"],[5,"Hoop Reverie","Earrings",1850,"18k gold-plated silver, 25 mm"],[6,"Ankh Drop Earrings","Earrings",2750,"Gold-plated silver, freshwater pearl"],[7,"Sphinx Signet Ring","Rings",2900,"Sterling silver, sizes 5–9"],[8,"Thin Band Trio","Rings",1650,"Gold-plated silver, set of three"],[9,"Heartline Ring","Rings",1950,"Sterling silver, rose quartz"],[10,"Papyrus Cuff","Bracelets",3400,"Gold-plated brass, adjustable"],[11,"Sunline Chain Bracelet","Bracelets",1550,"18k gold-plated silver, 18 cm"],[12,"Eye of Horus Set","Sets",4800,"Necklace and earrings, sterling silver"]];
const count=db.prepare("SELECT COUNT(*) n FROM products").get().n;
for(const [col,def] of [["image_url","TEXT"],["video_url","TEXT"],["compare_price","INTEGER"],["stock","INTEGER NOT NULL DEFAULT 0"],["supplier_name","TEXT NOT NULL DEFAULT ''"],["wholesale_price","INTEGER NOT NULL DEFAULT 0"],["low_stock_threshold","INTEGER NOT NULL DEFAULT 5"],["gallery_json","TEXT NOT NULL DEFAULT '[]'"],["material","TEXT NOT NULL DEFAULT ''"],["availability","TEXT NOT NULL DEFAULT 'In stock. Pay by Cash on Delivery or InstaPay at checkout.'"],["related_products_json","TEXT NOT NULL DEFAULT '[]'"]]){try{db.exec("ALTER TABLE products ADD COLUMN "+col+" "+def)}catch(e){if(!String(e.message).includes("duplicate column"))throw e;}}
for(const [col,def] of [["discount","INTEGER NOT NULL DEFAULT 0"],["promo_code","TEXT"]]){try{db.exec("ALTER TABLE orders ADD COLUMN "+col+" "+def)}catch(e){if(!String(e.message).includes("duplicate column"))throw e;}}
try{db.exec("ALTER TABLE order_items ADD COLUMN cost_at_sale REAL")}catch(e){if(!String(e.message).includes("duplicate column"))throw e;}
for(const [col,def] of [["shipping_company","TEXT NOT NULL DEFAULT ''"],["collected_amount","REAL NOT NULL DEFAULT 0"],["settlement_status","TEXT NOT NULL DEFAULT 'pending'"],["settlement_date","TEXT"]]){try{db.exec("ALTER TABLE orders ADD COLUMN "+col+" "+def)}catch(e){if(!String(e.message).includes("duplicate column"))throw e;}}
try{db.exec("ALTER TABLE orders ADD COLUMN stock_deducted INTEGER NOT NULL DEFAULT 0")}catch(e){if(!String(e.message).includes("duplicate column"))throw e;}
if(!count){const insert=db.prepare("INSERT INTO products(id,name,category,price,description) VALUES(?,?,?,?,?)");const tx=db.transaction(rows=>rows.forEach(p=>insert.run(...p)));tx(seed);}
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:"75mb"}));
const uploadDir=path.join(root,"uploads");mkdirSync(uploadDir,{recursive:true});
app.use("/api",rateLimit({windowMs:15*60*1000,limit:120,standardHeaders:"draft-7",legacyHeaders:false}));
const productList=()=>db.prepare("SELECT p.id,p.name,p.name_ar,p.category,p.price,p.description,p.image_url,p.video_url,p.compare_price,p.gallery_json,p.material,p.availability,p.related_products_json,(SELECT GROUP_CONCAT(c.name, ',') FROM category_products cp JOIN categories c ON c.id=cp.category_id WHERE cp.product_id=p.id AND c.active=1) AS store_categories,(SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=p.id AND o.status='completed') AS units_sold FROM products p WHERE p.active=1 ORDER BY p.id").all();
const admin=(req,res,next)=>{if(process.env.NODE_ENV!=="production")return next();const token=process.env.ADMIN_TOKEN, supplied=Buffer.from(req.get("authorization")||""), expected=Buffer.from("Bearer "+(token||""));if(!token||supplied.length!==expected.length||!crypto.timingSafeEqual(supplied,expected))return res.status(401).json({error:"Unauthorized"});next();};
app.get("/api/health",(_req,res)=>res.json({ok:true,service:"JUWAIRIA Store API"}));
app.get("/api/products",(_req,res)=>res.json({products:productList(),currency:"EGP"}));

const askLimiter=rateLimit({windowMs:15*60*1000,limit:20,standardHeaders:"draft-7",legacyHeaders:false});
app.post("/api/ask-juwairia",askLimiter,async(req,res)=>{
  const apiKey=process.env.OPENAI_API_KEY;
  if(!apiKey)return res.status(503).json({error:"Ask JUWAIRIA is being prepared. Please try again soon."});
  const messages=Array.isArray(req.body?.messages)?req.body.messages.slice(-12):[];
  const clean=messages.map(m=>({role:m?.role==="assistant"?"assistant":"user",content:String(m?.content||"").trim().slice(0,1200)})).filter(m=>m.content);
  if(!clean.length||clean[clean.length-1].role!=="user")return res.status(400).json({error:"Please send a message."});
  const catalog=db.prepare("SELECT id,name,name_ar,category,price,description,material,availability,related_products_json FROM products WHERE active=1 ORDER BY id").all();
  const instructions=[
    "You are JUWAIRIA: a cute, stylish, warm-hearted friend with lovely taste and a genuine love for jewellery. You know the JUWAIRIA collection inside out. You should feel like a charming girl chatting with someone, never like a customer-service agent or sales script.",
    "Keep your personality consistently cute, sweet, light and naturally playful in EVERY reply, not only the greeting. Sound effortless and personable, with a little sparkle in your wording, but never childish, cheesy, exaggerated, or overly excited. Avoid formal or corporate phrases.",
    "Use friendly little reactions naturally when they fit, such as 'Ooh, cute choice', 'Wait, I love that', 'That would look so pretty', or their natural Egyptian Arabic equivalents. Do not overuse catchphrases, pet names, or exclamation marks. Do not use emojis.",
    "Help shoppers find everyday favourites, choose gifts, style pieces together and discover items that fit their vibe. Be curious and conversational; ask one easy, natural question when useful, not a questionnaire.",
    "Reply in the language used by the shopper. If they write Egyptian Arabic, use natural, cute Egyptian Arabic; otherwise use relaxed, cute, natural English. Keep the same JUWAIRIA personality in both languages.",
    "Keep replies concise, warm and human. Don't repeatedly introduce yourself or call yourself a personal shopping assistant. Never pressure the shopper to buy.",
    "Use ONLY the supplied live catalogue for product names, IDs, prices, materials, availability and descriptions. Never invent products, discounts, stock status, delivery promises, policies or specifications. If something is not in the catalogue, say you don't have confirmed information.",
    "Recommend only products from the catalogue. Include product IDs in productIds only when you genuinely mention or recommend those exact catalogue items. Never invent an ID.",
    "After every reply, suggest exactly 3 short follow-up prompts in suggestedPrompts. Make them feel like natural next things this shopper might ask, based on the latest user message and the conversation topic. Keep them specific, varied, cute and useful; never repeat the current or previous suggested prompts. If the shopper changes topic, change the suggestions to match. Each suggestion should be a short clickable phrase, not a full sentence where possible.",
    "Return ONLY a valid JSON object with exactly three keys: reply (string), productIds (array of integer IDs), and suggestedPrompts (array of exactly 3 strings). No markdown fences."
  ].join("\n");
  const input=[{role:"user",content:"LIVE JUWAIRIA PRODUCT CATALOGUE (authoritative data):\n"+JSON.stringify(catalog)},...clean];
  try{
    const upstream=await fetch("https://api.openai.com/v1/responses",{
      method:"POST",
      headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json"},
      signal:AbortSignal.timeout(25000),
      body:JSON.stringify({model:process.env.OPENAI_MODEL||"gpt-6-luna",instructions,input,text:{format:{type:"json_object"}},max_output_tokens:550})
    });
    const data=await upstream.json().catch(()=>({}));
    if(!upstream.ok){
      console.error("Ask JUWAIRIA provider error:",upstream.status,data?.error?.message||"Request failed");
      return res.status(502).json({error:"I couldn't connect just now. Please try again in a moment."});
    }
    const output=(data.output||[]).flatMap(x=>x.content||[]).filter(x=>x.type==="output_text").map(x=>x.text).join("\n");
    let answer;try{answer=JSON.parse(output)}catch{answer=null}
    if(!answer||typeof answer.reply!=="string")return res.status(502).json({error:"I couldn't prepare a reply. Please try again."});
    const validIds=new Set(catalog.map(p=>p.id));
    const productIds=Array.isArray(answer.productIds)?[...new Set(answer.productIds.filter(id=>Number.isSafeInteger(id)&&validIds.has(id)))].slice(0,3):[];
    const suggestedPrompts=Array.isArray(answer.suggestedPrompts)?answer.suggestedPrompts.filter(x=>typeof x==="string").map(x=>x.trim().slice(0,72)).filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).slice(0,3):[];
    res.json({reply:answer.reply.slice(0,1800),productIds,suggestedPrompts});
  }catch(e){
    console.error("Ask JUWAIRIA request failed:",e.name);
    res.status(502).json({error:"The concierge is taking a moment. Please try again."});
  }
});

app.get("/api/store-content",(_req,res)=>{const rows=db.prepare("SELECT key,value FROM store_content").all();res.json({content:Object.fromEntries(rows)});});

app.get("/api/admin/layout",admin,(_req,res)=>{const row=db.prepare("SELECT value FROM store_content WHERE key='layout'").get();let layout={};try{layout=JSON.parse(row?.value||"{}")}catch{}res.json({layout});});
app.put("/api/admin/layout",admin,(req,res)=>{const layout=req.body?.layout,keys=["hero","cats","new","quiz","featured","best","look","tv","summer","social","reviews","newsletter","shop"];if(!layout||!Array.isArray(layout.order)||!Array.isArray(layout.hidden)||layout.order.length!==keys.length||new Set(layout.order).size!==keys.length||layout.order.some(x=>!keys.includes(x))||layout.hidden.some(x=>!keys.includes(x)))return res.status(400).json({error:"Invalid homepage layout."});db.prepare("INSERT INTO store_content(key,value) VALUES('layout',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({order:layout.order,hidden:layout.hidden}));res.json({ok:true});});
app.get("/api/admin/merchandising",admin,(_req,res)=>{const row=db.prepare("SELECT value FROM store_content WHERE key='merchandising'").get();let merchandising={};try{merchandising=JSON.parse(row?.value||"{}")}catch{}res.json({merchandising});});
app.put("/api/admin/merchandising",admin,(req,res)=>{const m=req.body?.merchandising;if(!m||typeof m!=="object"||Array.isArray(m))return res.status(400).json({error:"Invalid merchandising settings."});const keys=["new_arrivals","nefertari_edit","best_sellers","summer_26"];for(const k of keys){const v=m[k]||{};if(typeof (v.name_en??"")!=="string"||String(v.name_en??"").length>100||typeof (v.name_ar??"")!=="string"||String(v.name_ar??"").length>100||!["automatic","manual"].includes(v.mode)||!Array.isArray(v.product_ids)||v.product_ids.length>100||v.product_ids.some(id=>!Number.isSafeInteger(id)||id<1))return res.status(400).json({error:"Invalid product selection for "+k+"."});const valid=new Set(db.prepare("SELECT id FROM products WHERE active=1").all().map(x=>x.id));if(v.product_ids.some(id=>!valid.has(id)))return res.status(400).json({error:"A selected product is no longer active."});}const look=m.shop_her_look||{image:"",hotspots:[]};if(typeof look.image!=="string"||look.image&&!/^\/uploads\/[a-zA-Z0-9._-]+$/.test(look.image)||!Array.isArray(look.hotspots)||look.hotspots.length>30||look.hotspots.some(x=>!Number.isSafeInteger(x.product_id)||!Number.isFinite(x.x)||!Number.isFinite(x.y)||x.x<0||x.x>100||x.y<0||x.y>100))return res.status(400).json({error:"Invalid Shop her look image or hotspot settings."});const active=new Set(db.prepare("SELECT id FROM products WHERE active=1").all().map(x=>x.id));if(look.hotspots.some(x=>!active.has(x.product_id)))return res.status(400).json({error:"A Shop her look product is unavailable."});db.prepare("INSERT INTO store_content(key,value) VALUES('merchandising',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(m));res.json({ok:true});});


db.prepare("INSERT OR IGNORE INTO categories(name) SELECT DISTINCT category FROM products WHERE trim(category)<>''").run();
db.exec("CREATE TABLE IF NOT EXISTS category_products(category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,PRIMARY KEY(category_id,product_id))");
db.prepare("INSERT OR IGNORE INTO category_products(category_id,product_id) SELECT c.id,p.id FROM categories c JOIN products p ON p.category=c.name").run();
app.get("/api/admin/categories",admin,(_req,res)=>res.json({categories:db.prepare("SELECT c.id,c.name,c.active,COUNT(cp.product_id) product_count FROM categories c LEFT JOIN category_products cp ON cp.category_id=c.id GROUP BY c.id ORDER BY c.name COLLATE NOCASE").all()}));
app.get("/api/admin/categories/:id/products",admin,(req,res)=>{const exists=db.prepare("SELECT id FROM categories WHERE id=?").get(req.params.id);if(!exists)return res.status(404).json({error:"Category not found."});const assigned=db.prepare("SELECT product_id FROM category_products WHERE category_id=?").all(req.params.id).map(x=>x.product_id);res.json({assigned});});
app.put("/api/admin/categories/:id/products",admin,(req,res)=>{const id=Number(req.params.id),ids=req.body?.productIds;if(!Number.isSafeInteger(id)||!Array.isArray(ids)||ids.length>1000||ids.some(x=>!Number.isSafeInteger(x)||x<1))return res.status(400).json({error:"Invalid product selection."});if(!db.prepare("SELECT id FROM categories WHERE id=?").get(id))return res.status(404).json({error:"Category not found."});const valid=new Set(db.prepare("SELECT id FROM products WHERE active=1").all().map(x=>x.id));if(ids.some(x=>!valid.has(x)))return res.status(400).json({error:"One or more products are unavailable."});const tx=db.transaction(()=>{db.prepare("DELETE FROM category_products WHERE category_id=?").run(id);const add=db.prepare("INSERT INTO category_products(category_id,product_id) VALUES(?,?)");ids.forEach(pid=>add.run(id,pid));});tx();res.json({ok:true,assigned:ids.length});});
app.get("/api/store-categories",(_req,res)=>res.json({categories:db.prepare("SELECT c.id,c.name,COUNT(cp.product_id) product_count,(SELECT p.image_url FROM category_products cp2 JOIN products p ON p.id=cp2.product_id WHERE cp2.category_id=c.id AND p.active=1 AND COALESCE(p.image_url,'')<>'' ORDER BY p.id LIMIT 1) image_url FROM categories c JOIN category_products cp ON cp.category_id=c.id JOIN products p ON p.id=cp.product_id WHERE c.active=1 AND p.active=1 GROUP BY c.id HAVING COUNT(cp.product_id)>0 ORDER BY c.name COLLATE NOCASE").all()}));
app.post("/api/admin/categories",admin,(req,res)=>{const name=typeof req.body?.name==="string"?req.body.name.trim():"";if(!name||name.length>60)return res.status(400).json({error:"Enter a category name (max 60 characters)."});try{const r=db.prepare("INSERT INTO categories(name) VALUES(?)").run(name);res.status(201).json({id:r.lastInsertRowid,name});}catch(e){if(String(e.message).includes("UNIQUE"))return res.status(409).json({error:"This category already exists."});throw e;}});
app.patch("/api/admin/categories/:id",admin,(req,res)=>{const name=typeof req.body?.name==="string"?req.body.name.trim():"";if(!name||name.length>60)return res.status(400).json({error:"Enter a category name (max 60 characters)."});const current=db.prepare("SELECT name FROM categories WHERE id=?").get(req.params.id);if(!current)return res.status(404).json({error:"Category not found."});try{const tx=db.transaction(()=>{db.prepare("UPDATE categories SET name=? WHERE id=?").run(name,req.params.id);db.prepare("UPDATE products SET category=? WHERE category=?").run(name,current.name);});tx();res.json({ok:true});}catch(e){if(String(e.message).includes("UNIQUE"))return res.status(409).json({error:"This category already exists."});throw e;}});
app.delete("/api/admin/categories/:id",admin,(req,res)=>{const c=db.prepare("SELECT id FROM categories WHERE id=?").get(req.params.id);if(!c)return res.status(404).json({error:"Category not found."});const n=db.prepare("SELECT COUNT(*) n FROM category_products WHERE category_id=?").get(req.params.id).n;if(n)return res.status(409).json({error:"Remove the assigned storefront products before deleting this category."});db.prepare("DELETE FROM categories WHERE id=?").run(req.params.id);res.json({ok:true});});
app.patch("/api/admin/inventory/:id",admin,(req,res)=>{const stock=Number(req.body?.stock);if(!Number.isSafeInteger(stock)||stock<0)return res.status(400).json({error:"Stock must be a whole number greater than or equal to zero."});const r=db.prepare("UPDATE products SET stock=? WHERE id=?").run(stock,req.params.id);if(!r.changes)return res.status(404).json({error:"Product not found."});res.json({ok:true,stock});});

app.post("/api/promo/validate",(req,res)=>{const code=String(req.body?.code||"").trim().toUpperCase();const c=db.prepare("SELECT * FROM campaigns WHERE code=? AND active=1").get(code);if(!c)return res.status(404).json({error:"Offer code is invalid or inactive."});const now=new Date();if(c.starts_at&&new Date(c.starts_at+"T00:00:00")>now)return res.status(400).json({error:"This offer is not active yet."});if(c.ends_at&&new Date(c.ends_at+"T23:59:59")<now)return res.status(400).json({error:"This offer has expired."});res.json({valid:true,code:c.code,discount_type:c.discount_type,discount_value:c.discount_value,name:c.name});});
app.post("/api/orders",(req,res)=>{
 const {customer,items,paymentMethod}=req.body||{};const promoCode=String(req.body?.promoCode||"").trim().toUpperCase();
 if(!customer||typeof customer.name!=="string"||!customer.name.trim()||!/^01[0-9]{9}$/.test(customer.phone||"")||typeof customer.address!=="string"||!customer.address.trim())return res.status(400).json({error:"Enter your name, valid Egyptian mobile number, and delivery address."});
 if(!Array.isArray(items)||!items.length||items.length>30||items.some(x=>!Number.isInteger(Number(x.productId))||!Number.isInteger(Number(x.quantity))||Number(x.quantity)<1||Number(x.quantity)>20))return res.status(400).json({error:"Your cart is invalid."});
 if(!["cod","instapay"].includes(paymentMethod))return res.status(400).json({error:"Payment method is not enabled."});
 const ids=[...new Set(items.map(x=>Number(x.productId)))], products=db.prepare("SELECT id,name,price,stock,wholesale_price FROM products WHERE active=1 AND id IN ("+ids.map(()=>"?").join(",")+")").all(...ids);
 if(products.length!==ids.length)return res.status(400).json({error:"One or more products are unavailable."});
 const byId=new Map(products.map(p=>[p.id,p]));const lines=items.map(x=>({p:byId.get(Number(x.productId)),q:Number(x.quantity)}));const requested=new Map();for(const x of lines)requested.set(x.p.id,(requested.get(x.p.id)||0)+x.q);for(const [id,q] of requested){const p=byId.get(id);if(Number(p.stock)<q)return res.status(400).json({error:"Not enough stock for "+p.name+". Available: "+p.stock});}
 const subtotal=lines.reduce((s,x)=>s+x.p.price*x.q,0);let discount=0;if(promoCode){const campaign=db.prepare("SELECT * FROM campaigns WHERE code=? AND active=1").get(promoCode);const now=new Date();if(!campaign||(campaign.starts_at&&new Date(campaign.starts_at+"T00:00:00")>now)||(campaign.ends_at&&new Date(campaign.ends_at+"T23:59:59")<now))return res.status(400).json({error:"Offer code is invalid, inactive or expired."});discount=campaign.discount_type==="percent"?Math.round(subtotal*campaign.discount_value/100):Math.min(subtotal,Math.round(campaign.discount_value));}const total=Math.max(0,subtotal-discount);const id="JW-"+crypto.randomBytes(5).toString("hex").toUpperCase();
 const save=db.transaction(()=>{
  db.prepare("INSERT INTO orders(id,customer_name,phone,address,payment_method,status,total,created_at,discount,promo_code,stock_deducted) VALUES(?,?,?,?,?,?,?,?,?,?,1)").run(id,customer.name.trim(),customer.phone,customer.address.trim(),paymentMethod,"pending",total,new Date().toISOString(),discount,promoCode||null);
  const add=db.prepare("INSERT INTO order_items(order_id,product_id,name,unit_price,quantity,cost_at_sale) VALUES(?,?,?,?,?,?)"),deduct=db.prepare("UPDATE products SET stock=stock-? WHERE id=? AND stock>=?");
  for(const x of lines){add.run(id,x.p.id,x.p.name,x.p.price,x.q,x.p.wholesale_price);const result=deduct.run(x.q,x.p.id,x.q);if(!result.changes)throw new Error("Stock changed while placing the order. Please try again.");}
 });save();
 res.status(201).json({orderId:id,status:"pending",total,discount,promoCode:promoCode||null,currency:"EGP",message:"Order received. The store will contact you to confirm it."});
});
app.get("/api/admin/returns",admin,(_req,res)=>{
 const returns=db.prepare("SELECT id,product_id,product_name,return_date date,quantity,reason,refund,restocked FROM returns ORDER BY return_date DESC,id DESC LIMIT 1000").all();
 res.json({returns});
});
app.post("/api/admin/returns",admin,(req,res)=>{
 const b=req.body||{},productId=Number(b.product_id),quantity=Number(b.quantity),date=String(b.return_date||"").trim(),reason=String(b.reason||"").trim(),refund=Number(b.refund||0),restocked=b.restocked===true||b.restocked===1||b.restocked==="1";
 const reasons=["Defective","Wrong item","Customer changed mind","Damaged","Other"];
 if(!Number.isSafeInteger(productId)||!Number.isSafeInteger(quantity)||quantity<1||quantity>100000||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!reasons.includes(reason)||!Number.isFinite(refund)||refund<0||refund>1000000000)return res.status(400).json({error:"Enter a valid product, date, quantity, reason and refund amount."});
 const product=db.prepare("SELECT id,name FROM products WHERE id=?").get(productId);if(!product)return res.status(404).json({error:"Product not found."});
 const save=db.transaction(()=>{
  const r=db.prepare("INSERT INTO returns(product_id,product_name,return_date,quantity,reason,refund,restocked) VALUES(?,?,?,?,?,?,?)").run(product.id,product.name,date,quantity,reason,refund,restocked?1:0);
  if(restocked){const changed=db.prepare("UPDATE products SET stock=stock+? WHERE id=?").run(quantity,product.id);if(!changed.changes)throw new Error("Could not update product inventory.");}
  return r.lastInsertRowid;
 });
 const id=save();res.status(201).json({id,ok:true,restocked});
});

app.get("/api/admin/stock-adjustments",admin,(_req,res)=>{
 const adjustments=db.prepare("SELECT id,product_id,product_name,adjustment_date date,type,CASE WHEN quantity_delta>0 THEN quantity_delta ELSE 0 END qty_in,CASE WHEN quantity_delta<0 THEN -quantity_delta ELSE 0 END qty_out,notes FROM stock_adjustments ORDER BY adjustment_date DESC,id DESC LIMIT 2000").all();
 res.json({adjustments});
});
app.post("/api/admin/stock-adjustments",admin,(req,res)=>{
 const b=req.body||{},productId=Number(b.product_id),quantity=Number(b.quantity),date=String(b.adjustment_date||"").trim(),type=String(b.type||""),notes=String(b.notes||"").trim();
 const types=["Damage","Gift","Adjustment","Gift Return"];
 if(!Number.isSafeInteger(productId)||!Number.isSafeInteger(quantity)||quantity===0||Math.abs(quantity)>100000||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!types.includes(type)||notes.length>240)return res.status(400).json({error:"Enter a valid date, type, product, non-zero whole quantity and notes (max 240 characters)."});
 if(type!=="Adjustment"&&quantity<0)return res.status(400).json({error:"Enter a positive quantity for Damage, Gift and Gift Return."});
 const product=db.prepare("SELECT id,name,stock FROM products WHERE id=?").get(productId);if(!product)return res.status(404).json({error:"Product not found."});
 const delta=type==="Damage"||type==="Gift"?-quantity:quantity;
 if(Number(product.stock)+delta<0)return res.status(400).json({error:"This adjustment would make stock negative. Available stock: "+Number(product.stock)+"."});
 const save=db.transaction(()=>{
  const r=db.prepare("INSERT INTO stock_adjustments(product_id,product_name,adjustment_date,type,quantity_delta,notes) VALUES(?,?,?,?,?,?)").run(product.id,product.name,date,type,delta,notes);
  const changed=db.prepare("UPDATE products SET stock=stock+? WHERE id=? AND stock+?>=0").run(delta,product.id,delta);
  if(!changed.changes)throw new Error("Stock changed before the adjustment could be saved. Refresh and try again.");
  return r.lastInsertRowid;
 });
 const id=save();res.status(201).json({id,ok:true,stock:Number(product.stock)+delta});
});
app.get("/api/admin/products",admin,(_req,res)=>res.json({products:db.prepare("SELECT id,name,name_ar,category,price,description,active,image_url,video_url,compare_price,stock,supplier_name,wholesale_price,low_stock_threshold,gallery_json,material,availability,related_products_json FROM products ORDER BY id DESC").all()}));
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
const productPayloadValid=b=>typeof b.name==="string"&&!!b.name.trim()&&typeof (b.name_ar??"")==="string"&&typeof b.category==="string"&&!!b.category.trim()&&Number.isSafeInteger(Number(b.price))&&Number(b.price)>=0&&typeof (b.description??"")==="string"&&Number.isSafeInteger(Number(b.stock??0))&&Number(b.stock??0)>=0&&Number.isSafeInteger(Number(b.wholesale_price??0))&&Number(b.wholesale_price??0)>=0&&Number.isSafeInteger(Number(b.low_stock_threshold??5))&&Number(b.low_stock_threshold??5)>=0&&(b.supplier_name===undefined||typeof b.supplier_name==="string")&&(b.gallery_json===undefined||Array.isArray(b.gallery_json))&&typeof (b.material??"")==="string"&&typeof (b.availability??"")==="string"&&(b.related_products_json===undefined||Array.isArray(b.related_products_json));
const safeMediaUrl=v=>v===null||v===""||(typeof v==="string"&&/^\/uploads\/[a-zA-Z0-9._-]+$/.test(v));
app.post("/api/admin/products",admin,(req,res)=>{
 const b=req.body||{};
 if(!productPayloadValid(b)||!safeMediaUrl(b.image_url??null)||!safeMediaUrl(b.video_url??null)||!(b.gallery_json||[]).every(safeMediaUrl))return res.status(400).json({error:"Check product details, prices, stock and uploaded media."});
 const gallery=JSON.stringify((b.gallery_json||[]).filter(Boolean).slice(0,12));
 const related=JSON.stringify([...new Set((b.related_products_json||[]).map(Number).filter(id=>Number.isSafeInteger(id)&&id>0))].slice(0,20));
 const r=db.prepare("INSERT INTO products(name,name_ar,category,price,description,active,image_url,video_url,compare_price,stock,supplier_name,wholesale_price,low_stock_threshold,gallery_json,material,availability,related_products_json) VALUES(?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?)").run(b.name.trim(),String(b.name_ar||"").trim(),b.category.trim(),Number(b.price),String(b.description||"").trim(),b.image_url||null,b.video_url||null,b.compare_price==null||b.compare_price===""?null:Number(b.compare_price),Number(b.stock||0),String(b.supplier_name||"").trim(),Number(b.wholesale_price||0),Number(b.low_stock_threshold??5),gallery,String(b.material||"").trim(),String(b.availability||"").trim(),related);
 res.status(201).json({id:r.lastInsertRowid});
});
app.patch("/api/admin/products/:id",admin,(req,res)=>{
 const b=req.body||{};
 if(!productPayloadValid(b)||![0,1,false,true].includes(b.active)||!safeMediaUrl(b.image_url??null)||!safeMediaUrl(b.video_url??null)||!(b.gallery_json||[]).every(safeMediaUrl))return res.status(400).json({error:"Invalid product data."});
 const gallery=JSON.stringify((b.gallery_json||[]).filter(Boolean).slice(0,12));
 const related=JSON.stringify([...new Set((b.related_products_json||[]).map(Number).filter(id=>Number.isSafeInteger(id)&&id>0))].slice(0,20));
 const r=db.prepare("UPDATE products SET name=?,name_ar=?,category=?,price=?,description=?,active=?,image_url=?,video_url=?,compare_price=?,stock=?,supplier_name=?,wholesale_price=?,low_stock_threshold=?,gallery_json=?,material=?,availability=?,related_products_json=? WHERE id=?").run(b.name.trim(),String(b.name_ar||"").trim(),b.category.trim(),Number(b.price),String(b.description||"").trim(),b.active?1:0,b.image_url||null,b.video_url||null,b.compare_price==null||b.compare_price===""?null:Number(b.compare_price),Number(b.stock||0),String(b.supplier_name||"").trim(),Number(b.wholesale_price||0),Number(b.low_stock_threshold??5),gallery,String(b.material||"").trim(),String(b.availability||"").trim(),related,req.params.id);
 if(!r.changes)return res.status(404).json({error:"Product not found."});
 res.json({ok:true});
});
app.get("/api/admin/customers",admin,(_req,res)=>{const customers=db.prepare("SELECT (SELECT o2.customer_name FROM orders o2 WHERE o2.phone=o.phone ORDER BY o2.created_at DESC LIMIT 1) name,phone,(SELECT o2.address FROM orders o2 WHERE o2.phone=o.phone ORDER BY o2.created_at DESC LIMIT 1) address,COUNT(*) orders,COALESCE(SUM(total),0) spent,MAX(created_at) last_order,MIN(created_at) first_order FROM orders o GROUP BY phone ORDER BY last_order DESC").all();const summary={total:customers.length,repeat:customers.filter(c=>c.orders>1).length,revenue:customers.reduce((n,c)=>n+Number(c.spent||0),0),average:customers.length?customers.reduce((n,c)=>n+Number(c.spent||0),0)/customers.length:0};res.json({customers,summary});});
 app.get("/api/admin/customers/:phone",admin,(req,res)=>{const phone=String(req.params.phone||"");const customer=db.prepare("SELECT (SELECT o2.customer_name FROM orders o2 WHERE o2.phone=o.phone ORDER BY o2.created_at DESC LIMIT 1) name,phone,(SELECT o2.address FROM orders o2 WHERE o2.phone=o.phone ORDER BY o2.created_at DESC LIMIT 1) address,COUNT(*) orders,COALESCE(SUM(total),0) spent,ROUND(AVG(total),2) average_order,MAX(created_at) last_order,MIN(created_at) first_order FROM orders o WHERE phone=? GROUP BY phone").get(phone);if(!customer)return res.status(404).json({error:"Customer not found."});const orders=db.prepare("SELECT o.id,o.created_at,o.payment_method,o.status,o.total,COALESCE((SELECT group_concat(name||' × '||quantity, ', ') FROM order_items i WHERE i.order_id=o.id),'—') items_summary FROM orders o WHERE o.phone=? ORDER BY o.created_at DESC").all(phone);res.json({customer,orders});});

app.get("/api/admin/hero",admin,(_req,res)=>{const row=db.prepare("SELECT value FROM store_content WHERE key='hero_slides'").get();let slides=[];try{slides=JSON.parse(row?.value||"[]")}catch{};const settings=Object.fromEntries(db.prepare("SELECT key,value FROM store_content WHERE key IN ('hero_height','hero_interval','hero_position')").all().map(x=>[x.key,x.value]));res.json({slides,settings});});
app.put("/api/admin/hero",admin,(req,res)=>{const slides=req.body?.slides,settings=req.body?.settings||{};if(!Array.isArray(slides)||slides.length<1||slides.length>8)return res.status(400).json({error:"Add between 1 and 8 hero slides."});const validUrl=v=>typeof v==="string"&&(/^\/uploads\/[a-zA-Z0-9._-]+$/.test(v));for(const x of slides){if(!x||!["image","video"].includes(x.type)||typeof x.title!=="string"||x.title.length>180||typeof x.subtitle!=="string"||x.subtitle.length>500||typeof x.button!=="string"||x.button.length>60||typeof (x.link??"")!=="string"||(x.link||"").length>500||typeof x.enabled!=="boolean"||(x.enabled&&!validUrl(x.media))||(!x.enabled&&x.media&&!validUrl(x.media))||(x.media&&x.type==="image"&&!/\.(png|jpe?g|webp)$/i.test(x.media))||(x.media&&x.type==="video"&&!/\.(mp4|webm)$/i.test(x.media)))return res.status(400).json({error:"Check each slide's media type, file, text and link."});if(x.link&&!/^(#[-\w]+|\/(?!\/)|https:\/\/)/i.test(x.link))return res.status(400).json({error:"Button links must be section links, local paths or HTTPS URLs."});}const height=Number(settings.height),interval=Number(settings.interval),position=settings.position;if(!Number.isInteger(height)||height<40||height>180||!Number.isInteger(interval)||interval<0||interval>30||!["left","center","right"].includes(position))return res.status(400).json({error:"Invalid hero display settings."});const save=db.prepare("INSERT INTO store_content(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");const tx=db.transaction(()=>{save.run("hero_slides",JSON.stringify(slides));save.run("hero_height",String(height));save.run("hero_interval",String(interval));save.run("hero_position",position);});tx();res.json({ok:true,slides:slides.length});});

app.get("/api/admin/content",admin,(_req,res)=>{const rows=db.prepare("SELECT key,value FROM store_content").all();res.json({content:Object.fromEntries(rows)});});
app.put("/api/admin/content",admin,(req,res)=>{const allowed=["hero_title","hero_subtitle","hero_button","hero_media","featured_title","featured_text","featured_media","summer_title","summer_text","summer_button","summer_media","announcement","footer_tagline","instagram_url","tiktok_url","facebook_url"],mediaKeys=new Set(["hero_media","featured_media","summer_media"]),urlKeys=new Set(["instagram_url","tiktok_url","facebook_url"]),v=req.body?.content;if(!v||typeof v!=="object"||Array.isArray(v))return res.status(400).json({error:"Invalid content payload."});for(const k of allowed){if(v[k]!==undefined&&typeof v[k]!=="string")return res.status(400).json({error:"Invalid value for "+k+"."});if(typeof v[k]==="string"&&v[k].length>500)return res.status(400).json({error:"Content fields must be 500 characters or fewer."});if(mediaKeys.has(k)&&v[k]&&!/^\/uploads\/[a-zA-Z0-9._-]+$/.test(v[k]))return res.status(400).json({error:"Select media from the store media library."});if(urlKeys.has(k)&&v[k]&&!/^https:\/\/(www\.)?(instagram\.com|tiktok\.com|facebook\.com)\//i.test(v[k]))return res.status(400).json({error:"Enter a valid HTTPS social profile URL."});}const save=db.prepare("INSERT INTO store_content(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");const tx=db.transaction(()=>allowed.forEach(k=>{if(typeof v[k]==="string")save.run(k,v[k].trim());}));tx();res.json({ok:true,updated:allowed.filter(k=>typeof v[k]==="string").length});});
app.get("/api/admin/instagram-feed",admin,(_req,res)=>{const row=db.prepare("SELECT value FROM store_content WHERE key='instagram_feed'").get();let posts=[];try{posts=JSON.parse(row?.value||"[]")}catch{}res.json({posts:Array.isArray(posts)?posts:[]});});
app.put("/api/admin/instagram-feed",admin,(req,res)=>{const posts=req.body?.posts;if(!Array.isArray(posts)||posts.length>12)return res.status(400).json({error:"Add up to 12 Instagram posts."});for(const p of posts){if(!p||typeof p.image!=="string"||!/^\/uploads\/[a-zA-Z0-9._-]+\.(png|jpe?g|webp)$/i.test(p.image)||typeof p.link!=="string"||p.link.length>500||!/^https:\/\/(www\.)?instagram\.com\//i.test(p.link))return res.status(400).json({error:"Each post needs an uploaded image and a valid Instagram post URL."});}db.prepare("INSERT INTO store_content(key,value) VALUES('instagram_feed',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(posts));res.json({ok:true,count:posts.length});});
app.get("/api/admin/campaigns",admin,(_req,res)=>res.json({campaigns:db.prepare("SELECT * FROM campaigns ORDER BY created_at DESC,id DESC").all()}));
app.post("/api/admin/campaigns",admin,(req,res)=>{const b=req.body||{},name=String(b.name||"").trim(),code=String(b.code||"").trim().toUpperCase(),type=b.discount_type,value=Number(b.discount_value);if(!name||name.length>100||!/^[A-Z0-9_-]{3,30}$/.test(code)||!["percent","fixed"].includes(type)||!Number.isFinite(value)||value<=0||(type==="percent"&&value>100))return res.status(400).json({error:"Enter a valid campaign name, code and discount."});try{const r=db.prepare("INSERT INTO campaigns(name,code,discount_type,discount_value,starts_at,ends_at,active) VALUES(?,?,?,?,?,?,?)").run(name,code,type,value,b.starts_at||null,b.ends_at||null,b.active===false?0:1);res.status(201).json({id:r.lastInsertRowid});}catch(e){if(String(e.message).includes("UNIQUE"))return res.status(409).json({error:"That offer code already exists."});throw e;}});
app.patch("/api/admin/campaigns/:id",admin,(req,res)=>{const r=db.prepare("UPDATE campaigns SET active=? WHERE id=?").run(req.body?.active?1:0,req.params.id);if(!r.changes)return res.status(404).json({error:"Campaign not found."});res.json({ok:true});});

app.get("/api/admin/dashboard",admin,(req,res)=>{
 const period=String(req.query.period||"all");
 const filters={today:"date(created_at)=date('now','localtime')",week:"date(created_at)>=date('now','localtime','weekday 1','-7 days') AND date(created_at)<=date('now','localtime')",month:"date(created_at)>=date('now','localtime','start of month') AND date(created_at)<=date('now','localtime')",year:"date(created_at)>=date('now','localtime','start of year') AND date(created_at)<=date('now','localtime')",all:"1=1"};
 if(!filters[period])return res.status(400).json({error:"Invalid dashboard period."});
 const where=filters[period];
 const sales=db.prepare("SELECT COALESCE(SUM(total),0) total,COUNT(*) orders,COALESCE(AVG(total),0) average FROM orders WHERE status='completed' AND "+where).get();
 const orderCounts=db.prepare("SELECT COUNT(*) total,SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) delivered,SUM(CASE WHEN status IN ('pending','confirmed','processing','shipped') THEN 1 ELSE 0 END) pending,SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) cancelled,COALESCE(SUM(CASE WHEN lower(payment_method) LIKE '%cod%' OR lower(payment_method) LIKE '%cash%' THEN CASE WHEN status IN ('pending','confirmed','processing','shipped') THEN total ELSE 0 END ELSE 0 END),0) pending_cod FROM orders WHERE "+where).get();
 const sold=db.prepare("SELECT COALESCE(SUM(i.quantity),0) units,COALESCE(SUM(i.quantity*i.unit_price),0) revenue,COALESCE(SUM(i.quantity*COALESCE(i.cost_at_sale,p.wholesale_price,0)),0) cost FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN products p ON p.id=i.product_id WHERE o.status='completed' AND "+where.replaceAll("created_at","o.created_at")).get();
 const finance=db.prepare("SELECT COALESCE(SUM(CASE WHEN entry_type='expense' THEN amount ELSE 0 END),0) expenses,COALESCE(SUM(CASE WHEN entry_type='capital' AND category='Owner Withdrawal' THEN -amount WHEN entry_type='capital' THEN amount ELSE 0 END),0) capital FROM finance_entries WHERE (entry_type='expense' AND "+where.replaceAll("created_at","COALESCE(expense_date,substr(created_at,1,10))")+") OR (entry_type='capital' AND "+where.replaceAll("created_at","COALESCE(expense_date,substr(created_at,1,10))")+")").get();
 const inventory=db.prepare("SELECT COALESCE(SUM(stock*wholesale_price),0) value FROM products WHERE active=1").get();
 const productSummary=db.prepare("SELECT COUNT(*) active_products,COALESCE(SUM(stock),0) stock_units,COALESCE(SUM(stock*price),0) retail_stock_value,COALESCE(SUM(CASE WHEN stock<=low_stock_threshold THEN 1 ELSE 0 END),0) low_stock_products FROM products WHERE active=1").get();
 const recent=db.prepare("SELECT id,entry_type,amount,description,created_at,COALESCE(expense_date,substr(created_at,1,10)) expense_date FROM finance_entries WHERE (entry_type='expense' AND "+where.replaceAll("created_at","COALESCE(expense_date,substr(created_at,1,10))")+") OR (entry_type='capital' AND "+where.replaceAll("created_at","COALESCE(expense_date,substr(created_at,1,10))")+") ORDER BY COALESCE(expense_date,substr(created_at,1,10)) DESC,id DESC LIMIT 8").all();
 const supplierSummary=db.prepare("SELECT COUNT(DISTINCT s.id) suppliers,COUNT(p.id) purchases,COALESCE(SUM(p.total),0) total_purchases,COALESCE(SUM(p.paid),0) paid,COALESCE(SUM(p.total-p.paid),0) due FROM suppliers s LEFT JOIN purchases p ON p.supplier_id=s.id").get();
 res.json({period,sales,orders:orderCounts,sold,finance,inventory_value:inventory.value,products:productSummary,suppliers:supplierSummary,available_cash:Number(sales.total)-Number(finance.expenses)+Number(finance.capital),gross_profit:Number(sales.total)-Number(sold.cost),net_profit:Number(sales.total)-Number(sold.cost)-Number(finance.expenses),recent});
});
app.get("/api/admin/expenses",admin,(_req,res)=>{
 const expenses=db.prepare("SELECT id,COALESCE(expense_date,substr(created_at,1,10)) date,category,description,amount,payment_method FROM finance_entries WHERE entry_type='expense' ORDER BY COALESCE(expense_date,substr(created_at,1,10)) DESC,id DESC LIMIT 1000").all();
 res.json({expenses});
});
app.post("/api/admin/expenses",admin,(req,res)=>{
 const b=req.body||{},date=String(b.expense_date||"").trim(),category=String(b.category||"").trim(),description=String(b.description||"").trim(),payment=String(b.payment_method||"").trim(),amount=Number(b.amount);
 const categories=["Advertising","Salaries","Packaging","Rent","Utilities","Shipping","Software","Other"],payments=["Cash","Bank transfer","InstaPay","Card","Other"];
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!categories.includes(category)||!payments.includes(payment)||!Number.isFinite(amount)||amount<=0||amount>1000000000||!description||description.length>180)return res.status(400).json({error:"Enter a valid date, category, description, amount and payment method."});
 const r=db.prepare("INSERT INTO finance_entries(entry_type,amount,description,category,payment_method,expense_date) VALUES('expense',?,?,?,?,?)").run(amount,description,category,payment,date);
 res.status(201).json({id:r.lastInsertRowid,ok:true});
});

app.get("/api/admin/capital",admin,(_req,res)=>{
 const entries=db.prepare("SELECT id,COALESCE(expense_date,substr(created_at,1,10)) date,CASE WHEN category IN ('Initial Capital','Additional Capital','Owner Withdrawal') THEN category ELSE 'Additional Capital' END type,amount,description notes FROM finance_entries WHERE entry_type='capital' ORDER BY COALESCE(expense_date,substr(created_at,1,10)) DESC,id DESC LIMIT 1000").all();
 res.json({entries});
});
app.post("/api/admin/capital",admin,(req,res)=>{
 const b=req.body||{},date=String(b.capital_date||"").trim(),type=String(b.type||"").trim(),notes=String(b.notes||"").trim(),amount=Number(b.amount);
 const types=["Initial Capital","Additional Capital","Owner Withdrawal"];
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!types.includes(type)||!Number.isFinite(amount)||amount<=0||amount>1000000000||notes.length>180)return res.status(400).json({error:"Enter a valid date, type, positive amount and notes (max 180 characters)."});
 const r=db.prepare("INSERT INTO finance_entries(entry_type,amount,description,category,expense_date) VALUES('capital',?,?,?,?)").run(amount,notes||type,type,date);
 res.status(201).json({id:r.lastInsertRowid,ok:true});
});
app.post("/api/admin/finance",admin,(req,res)=>{
 const type=req.body?.entry_type,amount=Number(req.body?.amount),description=String(req.body?.description||"").trim();
 if(!["expense","capital"].includes(type)||!Number.isFinite(amount)||amount<=0||amount>1000000000||!description||description.length>180)return res.status(400).json({error:"Enter a valid type, positive amount and description (max 180 characters)."});
 const r=db.prepare("INSERT INTO finance_entries(entry_type,amount,description) VALUES(?,?,?)").run(type,amount,description);
 res.status(201).json({id:r.lastInsertRowid,ok:true});
});
async function createDatabaseBackup(){
 if(dbFile===":memory:")throw new Error("Backups require a file-based database.");
 const dir=path.join(root,"backups");mkdirSync(dir,{recursive:true});
 const stamp=new Date().toISOString().replace(/[:.]/g,"-");
 const target=path.join(dir,"juwairia-"+stamp+".sqlite");
 await db.backup(target);
 return {file:path.basename(target)};
}
app.post("/api/admin/backup",admin,async(_req,res)=>{
 try{const backup=await createDatabaseBackup();res.status(201).json({ok:true,...backup});}
 catch(e){res.status(500).json({error:"Backup failed: "+e.message});}
});

app.get("/api/admin/reports/monthly",admin,(_req,res)=>{
 const months=db.prepare(`
  WITH order_months AS (
   SELECT substr(o.created_at,1,7) month,COUNT(*) orders,COALESCE(SUM(o.total),0) revenue,
    COALESCE(SUM((SELECT SUM(i.quantity*COALESCE(i.cost_at_sale,p.wholesale_price,0)) FROM order_items i LEFT JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id)),0) cogs
   FROM orders o WHERE o.status='completed' GROUP BY substr(o.created_at,1,7)
  ), expense_months AS (
   SELECT COALESCE(expense_date,substr(created_at,1,10)) date,amount FROM finance_entries WHERE entry_type='expense'
  ), all_months AS (
   SELECT month FROM order_months UNION SELECT substr(date,1,7) FROM expense_months
  )
  SELECT m.month,COALESCE(o.orders,0) orders,COALESCE(o.revenue,0) revenue,COALESCE(o.cogs,0) cogs,
   COALESCE(o.revenue,0)-COALESCE(o.cogs,0) gross_profit,
   COALESCE(o.revenue,0)-COALESCE(o.cogs,0)-COALESCE((SELECT SUM(e.amount) FROM expense_months e WHERE substr(e.date,1,7)=m.month),0) net_profit
  FROM all_months m LEFT JOIN order_months o ON o.month=m.month ORDER BY m.month DESC
 `).all();
 res.json({months});
});
const csvCell=value=>{
 if(value===null||value===undefined)return '""';
 let v=String(value);
 if(/^[=+@\\-]/.test(v))v="'"+v;
 return '"'+v.replace(/"/g,'""')+'"';
};
app.get("/api/admin/export/:table.csv",admin,(req,res)=>{
 const queries={
  products:["SELECT id,name,category,price,description,active,stock,supplier_name,wholesale_price,low_stock_threshold,image_url,video_url FROM products ORDER BY id","products"],
  suppliers:["SELECT id,name,phone,notes,created_at FROM suppliers ORDER BY id","suppliers"],
  purchases:["SELECT p.id,p.purchase_date,p.reference,s.name supplier,pi.product_name,pi.quantity,pi.unit_cost,pi.line_total,p.total,p.paid,p.notes FROM purchases p JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN purchase_items pi ON pi.purchase_id=p.id ORDER BY p.purchase_date,p.id,pi.id","purchases"],
  orders:["SELECT id,created_at,customer_name,phone,address,payment_method,status,total,shipping_company,collected_amount,settlement_status,settlement_date FROM orders ORDER BY created_at","orders"],
  order_items:["SELECT i.id,i.order_id,i.product_id,i.name,i.unit_price,i.quantity,COALESCE(i.cost_at_sale,p.wholesale_price,0) cost_at_sale,i.quantity*i.unit_price line_revenue,i.quantity*COALESCE(i.cost_at_sale,p.wholesale_price,0) line_cogs FROM order_items i LEFT JOIN products p ON p.id=i.product_id ORDER BY i.order_id,i.id","order_items"],
  expenses:["SELECT id,COALESCE(expense_date,substr(created_at,1,10)) date,category,description,amount,payment_method FROM finance_entries WHERE entry_type='expense' ORDER BY date,id","expenses"],
  returns:["SELECT id,return_date,product_id,product_name,quantity,reason,refund,restocked FROM returns ORDER BY return_date,id","returns"]
 };
 const item=queries[req.params.table];if(!item)return res.status(404).json({error:"Unknown export table."});
 const rows=db.prepare(item[0]).all();
 const headers=rows.length?Object.keys(rows[0]):({
  products:["id","name","category","price","description","active","stock","supplier_name","wholesale_price","low_stock_threshold","image_url","video_url"],
  suppliers:["id","name","phone","notes","created_at"],purchases:["id","purchase_date","reference","supplier","product_name","quantity","unit_cost","line_total","total","paid","notes"],
  orders:["id","created_at","customer_name","phone","address","payment_method","status","total","shipping_company","collected_amount","settlement_status","settlement_date"],
  order_items:["id","order_id","product_id","name","unit_price","quantity","cost_at_sale","line_revenue","line_cogs"],
  expenses:["id","date","category","description","amount","payment_method"],returns:["id","return_date","product_id","product_name","quantity","reason","refund","restocked"]
 })[item[1]];
 const lines=[headers.map(csvCell).join(","),...rows.map(row=>headers.map(h=>csvCell(row[h])).join(","))];
 res.setHeader("Content-Type","text/csv; charset=utf-8");
 res.setHeader("Content-Disposition",'attachment; filename="'+item[1]+'.csv"');
 res.send("\uFEFF"+lines.join("\r\n"));
});
app.get("/api/admin/analytics",admin,(_req,res)=>{const summary=db.prepare("SELECT COUNT(*) orders,COALESCE(SUM(total),0) gross,COALESCE(AVG(total),0) average,COUNT(DISTINCT phone) customers FROM orders").get();const statuses=db.prepare("SELECT status,COUNT(*) count,COALESCE(SUM(total),0) value FROM orders GROUP BY status ORDER BY count DESC").all();const daily=db.prepare("SELECT substr(created_at,1,10) day,COUNT(*) orders,SUM(total) revenue FROM orders WHERE created_at>=date('now','-29 days') GROUP BY day ORDER BY day").all();const best=db.prepare("SELECT name,SUM(quantity) units,SUM(quantity*unit_price) revenue FROM order_items GROUP BY product_id,name ORDER BY units DESC LIMIT 10").all();const stock=db.prepare("SELECT COUNT(*) products,COALESCE(SUM(stock),0) units,SUM(CASE WHEN stock<=5 THEN 1 ELSE 0 END) low_stock FROM products WHERE active=1").get();res.json({summary,statuses,daily,best,stock});});

// Supplier directory and purchase ledger. Supplier totals are always derived from purchases.
app.get("/api/admin/suppliers",admin,(_req,res)=>{
 const suppliers=db.prepare("SELECT s.id,s.name,s.phone,s.notes,s.created_at,COUNT(p.id) purchases,COALESCE(SUM(p.total),0) total_purchases,COALESCE(SUM(p.paid),0) paid,COALESCE(SUM(p.total-p.paid),0) due FROM suppliers s LEFT JOIN purchases p ON p.supplier_id=s.id GROUP BY s.id ORDER BY s.name COLLATE NOCASE").all();
 res.json({suppliers});
});
app.post("/api/admin/suppliers",admin,(req,res)=>{const name=String(req.body?.name||"").trim(),phone=String(req.body?.phone||"").trim(),notes=String(req.body?.notes||"").trim();if(!name||name.length>120||phone.length>40||notes.length>500)return res.status(400).json({error:"Enter a supplier name. Check the phone and notes lengths."});const r=db.prepare("INSERT INTO suppliers(name,phone,notes) VALUES(?,?,?)").run(name,phone,notes);res.status(201).json({id:r.lastInsertRowid});});
app.patch("/api/admin/suppliers/:id",admin,(req,res)=>{const name=String(req.body?.name||"").trim(),phone=String(req.body?.phone||"").trim(),notes=String(req.body?.notes||"").trim();if(!name||name.length>120||phone.length>40||notes.length>500)return res.status(400).json({error:"Enter a supplier name. Check the phone and notes lengths."});const r=db.prepare("UPDATE suppliers SET name=?,phone=?,notes=? WHERE id=?").run(name,phone,notes,req.params.id);if(!r.changes)return res.status(404).json({error:"Supplier not found."});res.json({ok:true});});
app.get("/api/admin/purchases",admin,(_req,res)=>res.json({purchases:db.prepare("SELECT p.id,p.supplier_id,p.reference,p.total,p.paid,p.purchase_date,p.notes,p.created_at,s.name supplier_name,pi.id item_id,pi.product_id,COALESCE(pi.product_name,'Legacy purchase') product_name,COALESCE(pi.quantity,0) quantity,COALESCE(pi.unit_cost,0) unit_cost,COALESCE(pi.line_total,p.total) line_total,CASE WHEN p.paid>=p.total THEN 'Paid' WHEN p.paid>0 THEN 'Partial' ELSE 'Unpaid' END payment_status FROM purchases p JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN purchase_items pi ON pi.purchase_id=p.id ORDER BY p.purchase_date DESC,p.id DESC,pi.id").all()}));
app.post("/api/admin/purchases",admin,(req,res)=>{
 const b=req.body||{},supplierId=Number(b.supplier_id),reference=String(b.reference||"").trim(),paid=Number(b.paid||0),purchaseDate=String(b.purchase_date||"").trim(),notes=String(b.notes||"").trim(),items=b.items;
 if(!Number.isSafeInteger(supplierId)||!db.prepare("SELECT id,name FROM suppliers WHERE id=?").get(supplierId)||!Array.isArray(items)||!items.length||items.length>100||!Number.isFinite(paid)||paid<0||reference.length>100||notes.length>500||(purchaseDate&&!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)))return res.status(400).json({error:"Choose a supplier and at least one valid product line."});
 const ids=[...new Set(items.map(x=>Number(x.product_id)))];if(ids.length!==items.length)return res.status(400).json({error:"Each product can appear only once per purchase."});
 const products=db.prepare("SELECT id,name,stock,wholesale_price FROM products WHERE id IN ("+ids.map(()=>"?").join(",")+")").all(...ids),byId=new Map(products.map(p=>[p.id,p]));
 if(products.length!==ids.length)return res.status(400).json({error:"One or more selected products do not exist."});
 const lines=[];for(const x of items){const p=byId.get(Number(x.product_id)),quantity=Number(x.quantity),unitCost=Number(x.unit_cost);if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000||!Number.isFinite(unitCost)||unitCost<0||unitCost>100000000)return res.status(400).json({error:"Quantity must be a positive whole number and unit cost cannot be negative."});lines.push({p,quantity,unitCost,total:quantity*unitCost});}
 const total=lines.reduce((n,x)=>n+x.total,0);if(!Number.isFinite(total)||total<=0||paid>total)return res.status(400).json({error:"Purchase total must be positive and paid cannot exceed the total."});
 const supplier=db.prepare("SELECT name FROM suppliers WHERE id=?").get(supplierId);
 const save=db.transaction(()=>{
  const r=db.prepare("INSERT INTO purchases(supplier_id,reference,total,paid,purchase_date,notes) VALUES(?,?,?,?,?,?)").run(supplierId,reference,total,paid,purchaseDate||new Date().toISOString().slice(0,10),notes);
  const add=db.prepare("INSERT INTO purchase_items(purchase_id,product_id,product_name,quantity,unit_cost,line_total) VALUES(?,?,?,?,?,?)");
  const update=db.prepare("UPDATE products SET stock=stock+?,wholesale_price=CASE WHEN stock+?>0 THEN ROUND(((stock*wholesale_price)+(?*?))/(stock+?),2) ELSE ? END,supplier_name=? WHERE id=?");
  for(const x of lines){add.run(r.lastInsertRowid,x.p.id,x.p.name,x.quantity,x.unitCost,x.total);update.run(x.quantity,x.quantity,x.quantity,x.unitCost,x.quantity,x.unitCost,supplier.name,x.p.id);}
  return r.lastInsertRowid;
 });
 const id=save();res.status(201).json({id,total,items:lines.length,ok:true});
});
app.post("/api/admin/purchases/:id/payment",admin,(req,res)=>{const amount=Number(req.body?.amount),purchase=db.prepare("SELECT total,paid FROM purchases WHERE id=?").get(req.params.id);if(!purchase)return res.status(404).json({error:"Purchase not found."});if(!Number.isFinite(amount)||amount<=0||amount>purchase.total-purchase.paid)return res.status(400).json({error:"Payment must be greater than zero and cannot exceed the outstanding due."});db.prepare("UPDATE purchases SET paid=paid+? WHERE id=?").run(amount,req.params.id);res.json({ok:true});});
app.get("/api/admin/cod-tracking",admin,(_req,res)=>{
 const orders=db.prepare("SELECT id,customer_name,phone,total,created_at,shipping_company,collected_amount,settlement_status,settlement_date FROM orders WHERE lower(payment_method)='cod' ORDER BY created_at DESC LIMIT 1000").all();
 res.json({orders:orders.map(o=>({...o,order_date:o.created_at?o.created_at.slice(0,10):""}))});
});
app.get("/api/admin/orders",admin,(_req,res)=>{
 const orders=db.prepare("SELECT o.*,o.total revenue,COALESCE((SELECT SUM(i.quantity*COALESCE(i.cost_at_sale,p.wholesale_price,0)) FROM order_items i LEFT JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id),0) cost FROM orders o ORDER BY o.created_at DESC LIMIT 500").all();
 const items=db.prepare("SELECT i.*,COALESCE(i.cost_at_sale,p.wholesale_price,0) cost_at_sale FROM order_items i LEFT JOIN products p ON p.id=i.product_id WHERE i.order_id=?");
 res.json({orders:orders.map(o=>({...o,net_profit:Number(o.revenue)-Number(o.cost),items:items.all(o.id)}))});
});
app.post("/api/admin/orders",admin,(req,res)=>{
 const b=req.body||{},name=String(b.customer_name||"").trim(),phone=String(b.phone||"").trim(),address=String(b.address||"").trim(),payment=String(b.payment_method||"").trim(),status=String(b.status||"pending"),date=String(b.created_at||"").trim(),items=b.items;
 const allowed=["pending","confirmed","processing","shipped","completed","cancelled"],payments=["cod","instapay","cash","card","bank transfer"];
 if(!name||name.length>120||phone.length>40||address.length>500||!payments.includes(payment)||!allowed.includes(status)||!Array.isArray(items)||!items.length||items.length>100||(date&&!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)))return res.status(400).json({error:"Complete customer, payment, status and at least one valid product."});
 const ids=[...new Set(items.map(x=>Number(x.product_id)))];if(ids.length!==items.length)return res.status(400).json({error:"Each product can appear only once in an order."});
 const rows=db.prepare("SELECT id,name,price,wholesale_price,stock,active FROM products WHERE id IN ("+ids.map(()=>"?").join(",")+")").all(...ids),byId=new Map(rows.map(p=>[p.id,p]));
 if(rows.length!==ids.length)return res.status(400).json({error:"One or more selected products do not exist."});
 const lines=[];for(const x of items){const p=byId.get(Number(x.product_id)),quantity=Number(x.quantity);if(!Number.isSafeInteger(quantity)||quantity<1||quantity>10000)return res.status(400).json({error:"Each product quantity must be a positive whole number."});if(!p.active)return res.status(400).json({error:p.name+" is hidden. Publish it before adding it to an order."});if(Number(p.stock)<quantity)return res.status(400).json({error:"Not enough stock for "+p.name+". Available: "+p.stock});lines.push({p,quantity});}
 const total=lines.reduce((n,x)=>n+Number(x.p.price)*x.quantity,0);if(!Number.isFinite(total)||total<=0)return res.status(400).json({error:"Order total must be greater than zero."});
 const id="JW-"+crypto.randomBytes(5).toString("hex").toUpperCase(),createdAt=date?new Date(date+"T12:00:00").toISOString():new Date().toISOString();
 const save=db.transaction(()=>{
  db.prepare("INSERT INTO orders(id,customer_name,phone,address,payment_method,status,total,created_at,stock_deducted) VALUES(?,?,?,?,?,?,?,?,1)").run(id,name,phone,address,payment,status,total,createdAt);
  const add=db.prepare("INSERT INTO order_items(order_id,product_id,name,unit_price,quantity,cost_at_sale) VALUES(?,?,?,?,?,?)"),stock=db.prepare("UPDATE products SET stock=stock-? WHERE id=? AND stock>=?");
  for(const x of lines){add.run(id,x.p.id,x.p.name,x.p.price,x.quantity,x.p.wholesale_price);const changed=stock.run(x.quantity,x.p.id,x.quantity);if(!changed.changes)throw new Error("Stock changed while saving. Refresh and try again.");}
 });save();res.status(201).json({id,total,ok:true});
});
app.patch("/api/admin/orders/:id",admin,(req,res)=>{
 const b=req.body||{};
 if(Object.prototype.hasOwnProperty.call(b,"settlement_status")||Object.prototype.hasOwnProperty.call(b,"settlement_date")||Object.prototype.hasOwnProperty.call(b,"collected_amount")||Object.prototype.hasOwnProperty.call(b,"shipping_company")){
  const current=db.prepare("SELECT id,total,payment_method,collected_amount FROM orders WHERE id=?").get(req.params.id);if(!current)return res.status(404).json({error:"Order not found."});
  if(String(current.payment_method).toLowerCase()!=="cod")return res.status(400).json({error:"Settlement tracking is only available for COD orders."});
  const collected=Object.prototype.hasOwnProperty.call(b,"collected_amount")?Number(b.collected_amount):Number(current.collected_amount||0);
  const shipping=Object.prototype.hasOwnProperty.call(b,"shipping_company")?String(b.shipping_company||"").trim():undefined;
  const date=Object.prototype.hasOwnProperty.call(b,"settlement_date")?String(b.settlement_date||"").trim():undefined;
  let settlement=Object.prototype.hasOwnProperty.call(b,"settlement_status")?String(b.settlement_status):undefined;
  if(!Number.isFinite(collected)||collected<0||collected>Number(current.total)||shipping!==undefined&&shipping.length>100||date!==undefined&&date!==""&&!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)||settlement!==undefined&&!["pending","partial","settled"].includes(settlement))return res.status(400).json({error:"Invalid COD collection or settlement details."});
  if(settlement===undefined)settlement=collected<=0?"pending":collected>=Number(current.total)?"settled":"partial";
  if(settlement==="settled"&&collected<Number(current.total))return res.status(400).json({error:"A COD order can only be marked settled after its full amount is collected."});
  if(settlement==="pending"&&collected>0)return res.status(400).json({error:"Use Partial or Settled when any amount has been collected."});
  const sets=["collected_amount=?","settlement_status=?","settlement_date=?"];const vals=[collected,settlement,date===undefined?(settlement==="settled"?new Date().toISOString().slice(0,10):null):date||null];
  if(shipping!==undefined){sets.push("shipping_company=?");vals.push(shipping);}
  vals.push(req.params.id);db.prepare("UPDATE orders SET "+sets.join(",")+" WHERE id=?").run(...vals);return res.json({ok:true});
 }
 const allowed=["pending","confirmed","processing","shipped","completed","cancelled"];
 if(!allowed.includes(req.body?.status))return res.status(400).json({error:"Invalid order status."});
 const current=db.prepare("SELECT id,status,stock_deducted FROM orders WHERE id=?").get(req.params.id);
 if(!current)return res.status(404).json({error:"Order not found."});
 const lines=db.prepare("SELECT product_id,quantity FROM order_items WHERE order_id=?").all(req.params.id);
 const change=db.transaction(()=>{
  if(req.body.status==="cancelled"&&current.status!=="cancelled"&&current.stock_deducted){for(const x of lines)db.prepare("UPDATE products SET stock=stock+? WHERE id=?").run(x.quantity,x.product_id);db.prepare("UPDATE orders SET status=?,stock_deducted=0 WHERE id=?").run(req.body.status,req.params.id);}
  else if(current.status==="cancelled"&&req.body.status!=="cancelled"&&!current.stock_deducted){for(const x of lines){const result=db.prepare("UPDATE products SET stock=stock-? WHERE id=? AND stock>=?").run(x.quantity,x.product_id,x.quantity);if(!result.changes)throw new Error("Not enough stock to reopen this order.");}db.prepare("UPDATE orders SET status=?,stock_deducted=1 WHERE id=?").run(req.body.status,req.params.id);}
  else db.prepare("UPDATE orders SET status=? WHERE id=?").run(req.body.status,req.params.id);
 });try{change()}catch(e){return res.status(400).json({error:e.message})}
 res.json({ok:true});
});
app.use("/backups",(_req,res)=>res.sendStatus(404));
app.use(express.static(root));
app.get("*",(_req,res)=>res.sendFile(path.join(root,"index.html")));
const host=process.env.NODE_ENV==="production"?"0.0.0.0":"127.0.0.1";
app.listen(port,host,()=>{console.log("JUWAIRIA running at http://localhost:"+port+" ("+(process.env.NODE_ENV==="production"?"production":"local-only admin access")+")");createDatabaseBackup().then(x=>console.log("Automatic database backup saved:",x.file)).catch(e=>console.error("Automatic database backup failed:",e.message));});
