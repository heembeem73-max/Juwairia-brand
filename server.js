import "dotenv/config";
import express from "express";
import helmet from "helmet";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "100kb" }));

const orders = new Map();
const required = (v) => typeof v === "string" && v.trim().length > 0;

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "JUWAIRIA Store API" }));

app.post("/api/orders", (req, res) => {
  const { customer, items, paymentMethod } = req.body || {};
  if (!customer || !required(customer.name) || !/^01[0-9]{9}$/.test(customer.phone || "") || !required(customer.address)) {
    return res.status(400).json({ error: "Please provide a name, valid Egyptian mobile number, and delivery address." });
  }
  if (!Array.isArray(items) || items.length < 1 || items.length > 50 ||
      items.some((item) => !Number.isInteger(Number(item.productId)) || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1 || Number(item.quantity) > 20)) {
    return res.status(400).json({ error: "Your cart is invalid." });
  }
  if (!["cod", "instapay", "paymob"].includes(paymentMethod)) {
    return res.status(400).json({ error: "Unsupported payment method." });
  }
  if (paymentMethod === "paymob" && !process.env.PAYMOB_API_KEY) {
    return res.status(503).json({ error: "Online card payments are not configured yet. Add Paymob credentials to the private .env file before enabling card checkout." });
  }
  const id = "JW-" + crypto.randomBytes(5).toString("hex").toUpperCase();
  const order = { id, customer: { name: customer.name.trim(), phone: customer.phone, address: customer.address.trim() },
    items: items.map(({ productId, quantity }) => ({ productId: Number(productId), quantity: Number(quantity) })),
    paymentMethod, status: "pending", createdAt: new Date().toISOString() };
  orders.set(id, order);
  return res.status(201).json({ orderId: id, status: order.status, message: "Order received." });
});

app.get("/api/admin/orders", (req, res) => {
  const token = process.env.ADMIN_TOKEN;
  if (!token || req.get("authorization") !== `Bearer ${token}`) return res.status(401).json({ error: "Unauthorized" });
  res.json({ orders: [...orders.values()].sort((a,b) => b.createdAt.localeCompare(a.createdAt)) });
});

app.use(express.static(root));
app.get("*", (_req, res) => res.sendFile(path.join(root, "index.html")));
app.listen(port, () => console.log(`JUWAIRIA running at http://localhost:${port}`));
