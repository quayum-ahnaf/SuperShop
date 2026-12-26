import {rateLimit} from './db.mjs';
import {sequenceMap} from './sequence.mjs';
import { library } from "../recipe-library.mjs";
import { searchOnline } from "../recipe-search.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { demo, act, one, all, run, tx, user, token, Invalid, check, expected, } from "./domain.mjs";
const files = {
    "/": "public/index.html",
    "/htm.js": "node_modules/htm/dist/htm.mjs",
    "/bangla.woff2": "node_modules/@fontsource-variable/noto-sans-bengali/files/noto-sans-bengali-bengali-wght-normal.woff2",
    "/bn.js": "public/bn.js",
    "/i18n.js": "public/i18n.js",
    "/ui.js": "node_modules/htm/preact/standalone.mjs",
    "/icons.js": "node_modules/lucide/dist/umd/lucide.min.js",
    "/qr.js": "node_modules/qrcode-generator/dist/qrcode.mjs",
    "/font.woff2": "node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
};
for (let path of [
    "app.js",
    "dialog.js",
    "math.js",
    "planner.js",
    "recipes.js",
    "admin.js",
    "style.css",
    "shop.png",
    "0.png",
    "1.png",
    "2.png",
    "3.png",
    "ops.js",
])
    files["/" + path] = "public/" + path;
async function state(me) {
    const ingredients = await all("select recipe,pid,amount from ingredients"), sources = await all("select id,recipe from online_recipes where recipe is not null");
    const admin = me?.role === "admin", cashier = me?.role === "cashier", picker = me?.role === "picker";
    let result = {
        me,
        demo,
        onlineRecipes: !!process.env.MEALDB_API_KEY,
        recipeReviews: admin
            ? (await all("select * from online_recipes where requested=1 and recipe is null")).map((r) => ({ ...JSON.parse(r.data), requested: true }))
            : [],
        currency: process.env.CURRENCY || "BDT",
        products: (await all(admin
            ? "select *,(select available from usable where pid=products.id) available from products"
            : "select id,name,brand,category,unit,size,price,discount,tax,max(0,(select available from usable where pid=products.id)) available,image,description" +
                (picker ? ",barcode,aisle,shelf" : "") +
                " from products where active=1" +
                (picker ? " or reserved>0" : ""))),
        recipes: (await all("select * from recipes order by id")).map(x => {
          const metadata=library.find(r=>r.name===x.name);
          return {...x,sourceId:sources.find(r=>r.recipe===x.id)?.id,
            ...(metadata?{bn:metadata.bn,aliases:metadata.search,category:metadata.category}:{}),
            items:ingredients.filter(i=>i.recipe===x.id).map(({pid,amount})=>({pid,amount}))};
        }),
        offers: (await all("select * from campaigns" +
            (admin
                ? ""
                : " where active=1 and date('now','+6 hours') between start and end and cap>(select count(*) from orders where campaign=campaigns.id and status!='Cancelled')"))),
        orders: [],
        lists: {},
    };
    const extra = new Map((await all(`select c.pid, sub.name subcategory, round(avg(r.stars),1) rating, count(r.stars) votes,
max(case when v.uid=? then r.stars end) mine, max(case when v.uid=? then 1 else 0 end) purchased
from catalog c left join categories sub on c.subcategory=sub.id left join verified v on c.pid=v.pid left join ratings r on v.uid=r.uid and r.pid=v.pid group by c.pid, sub.name`, me?.id ?? 0, me?.id ?? 0)).map(({ pid, ...row }) => [pid, row]));
    for (const p of result.products) {
        Object.assign(p, extra.get(p.id));
        if (!demo)
            p.custom = true;
    }
    if (!me)
        return result;
    if (admin)
        for (let t of [
            "ledger",
            "brands",
            "categories",
            "quotes",
            "lots",
            "purchases",
            "deliveries",
            "suppliers",
            "shifts",
            "audit",
        ])
            result[t] = (await all("select * from " + t + " order by id desc"));
    if (admin)
        result.users = (await all("select id,name,role,active,email from users"));
    if (cashier) {
        result.expected = (await expected(me.id));
        result.shifts = (await all("select * from shifts where cashier=?", me.id));
    }
    if (me.role === "customer")
        result.lists = Object.fromEntries((await all("select * from lists where uid=?", me.id)).map((l) => [
            l.name,
            JSON.parse(l.data),
        ]));
    const scope = admin
        ? "TRUE"
        : cashier
            ? "o.status in ('Ready','Completed','Refunded')"
            : picker
                ? "(o.status='Confirmed' or o.picker=?)"
                : "o.uid=?";
    const args = admin || cashier ? [] : [me.id];
    const byOrder = new Map();
    result.orders = (await all("select o.* from orders o where " + scope + " order by o.id desc", ...args));
    for (const o of result.orders) {
        o.lines = [];
        o.history = [];
        if (picker)
            delete o.qr;
        else
            o.returns = [];
        byOrder.set(o.id, o);
    }
    const scoped = async (q, suffix = "") => (await all(q + " where " + scope + suffix, ...args));
    for (const l of (await scoped("select l.*,p.brand,p.unit,p.size,coalesce(r.qty,0) returned from lines l join orders o on l.oid=o.id left join packages p on p.line=l.id left join returned_qty r on r.line=l.id", " order by l.id"))) {
        if (!admin)
            delete l.cost;
        byOrder.get(l.oid).lines.push(l);
    }
    const reads = me.role === "customer"
        ? new Map((await all("select oid,history from notification_reads where uid=?", me.id)).map((x) => [x.oid, x.history]))
        : null;
    for (const h of (await scoped("select h.* from history h join orders o on h.oid=o.id", " order by h.id"))) {
        const o = byOrder.get(h.oid);
        o.history.push({ status: h.status, at: h.at });
        if (reads)
            o.unread =
                !!o.unread || (h.actor !== me.id && h.id > (reads.get(o.id) || 0));
    }
    if (!picker) {
        for (const payment of (await scoped("select p.*,t.received,t.changeDue from payments p join orders o on p.oid=o.id left join tender t on t.oid=p.oid"))) {
            if (!admin)
                delete payment.cogs;
            byOrder.get(payment.oid).payment = payment;
        }
        const refunds = new Map();
        for (const r of (await scoped("select r.* from returns r join orders o on r.oid=o.id", " order by r.id desc"))) {
            r.items = [];
            refunds.set(r.id, r);
            byOrder.get(r.oid).returns.push(r);
        }
        for (const l of (await scoped("select rl.* from return_lines rl join returns r on r.id=rl.request join orders o on o.id=r.oid")))
            refunds.get(l.request).items.push(l);
    }
    return result;
}
const digest = (x) => createHash("sha256").update(x).digest("hex");
export async function handler(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'");
    const path = req.url.split("?")[0];
    if (path === "/health" && req.method === "GET") {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        return res.end(JSON.stringify({ service: "smartbazar", apiVersion: 1, storage: "shared-server", refreshSeconds: 10 }));
    }
    if (Object.hasOwn(files, path)) {
        res.setHeader("Content-Type", path.endsWith(".js")
            ? "text/javascript"
            : path.endsWith(".css")
                ? "text/css"
                : path.endsWith(".png")
                    ? "image/png"
                    : path.endsWith(".woff2")
                        ? "font/woff2"
                        : "text/html; charset=utf-8");
        return res.end(readFileSync(files[path]));
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    try {
        const a = path.split("/")[2];
        check(path.startsWith("/api/") &&
            req.method === "POST" &&
            req.headers["content-type"] === "application/json" &&
            req.headers["x-smart"] === "1" &&
            (!req.headers.origin ||
                req.headers.origin ===
                    (process.env.ORIGIN || "http://" + req.headers.host)), "Access denied");
        let chunks = [], len = 0;
        if(req.body === undefined) for await (const chunk of req) {
            len += chunk.length;
            check(len < 1500000, "Image too large");
            chunks.push(chunk);
        }
        let b = req.body !== undefined ? (typeof req.body === "string" ? JSON.parse(req.body) : req.body) : JSON.parse(Buffer.concat(chunks).toString()), key = digest(req.headers.cookie?.match(/(?:^|; )sid=([a-f0-9]+)/)?.[1] || ""), now = Date.now();
        const me = (await one("select id,name,role,points from users join sessions on users.id=sessions.uid where active=1 and token=? and expires>?", key, now));
        let data;
        if (a === "state")
            data = await tx(() => state(me), {readOnly:true});
        else if (a === "recipeSearch") {
            check(me, "Sign in first");
            check(await rateLimit("recipe-"+me.id,12,now),"Try again in one minute");
            try {
                const found = await searchOnline(b.query);
                data = (await tx(async () => (await sequenceMap(found, async (r) => {
                    (await run("insert into online_recipes(id,data) values(?,?) on conflict(id) do nothing", r.id, JSON.stringify(r)));
                    const stored = (await one("select * from online_recipes where id=?", r.id));
                    return {
                        ...JSON.parse(stored.data),
                        recipe: stored.recipe,
                        requested: !!stored.requested,
                    };
                }))));
            }
            catch (e) {
                throw new Invalid(e.name === "TimeoutError" ? "Recipe provider unavailable" : e.message);
            }
        }
        else if (a === "login" || a === "register") {
            const ip = process.env.VERCEL ? req.headers['x-forwarded-for']?.split(',')[0]?.trim() : req.socket.remoteAddress;
            check(await rateLimit("login-"+digest(ip || "unknown"),20,now),"Try again in one minute");
            let uid;
            if (a === "register")
                uid = (await user(b.email, b.name, b.password));
            else {
                let row = (await one("select * from users where email=? and active=1", String(b.email).trim().toLowerCase()));
                check(row &&
                    row.role === b.role &&
                    typeof b.password === "string" &&
                    b.password.length <= 128 &&
                    timingSafeEqual(scryptSync(b.password, row.hash.split(":")[0], 32), Buffer.from(row.hash.split(":")[1], "hex")), "Invalid credentials or role");
                uid = row.id;
            }
            const sid = token();
            (await run("delete from sessions where expires<? or token=?", now, key));
            (await run("insert into sessions values(?,?,?)", digest(sid), uid, now + 43200000));
            res.setHeader("Set-Cookie", "sid=" +
                sid +
                "; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200" +
                (process.env.NODE_ENV === "production" ? "; Secure" : ""));
        }
        else if (a === "logout") {
            (await run("delete from sessions where token=?", key));
            res.setHeader("Set-Cookie", "sid=; Max-Age=0; Path=/");
        }
        else {
            check(me, "Sign in first");
            data = (await tx(async () => {
                const r = (await act(me, a, b));
                if (a !== "quote")
                    (await run("insert into audit(uid,action,ref,at) values(?,?,?,?)", me.id, a, String(b.oid || b.id || r?.lastInsertRowid || r || ""), now));
                if (a === "toggle")
                    (await run("delete from sessions where uid=?", b.id));
                return r;
            }));
        }
        res.end(JSON.stringify({ data }));
    }
    catch (e) {
        if (!(e instanceof Invalid)) console.error("Database request failed:", e.code || e.message);
        res.statusCode = 400;
        res.end(JSON.stringify({
            error: e instanceof Invalid
                ? e.message
                : "Check fields, duplicate records or stock constraints",
        }));
    }

}
export const server = createServer(handler);
