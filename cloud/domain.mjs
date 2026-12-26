import {sequenceMap} from './sequence.mjs';
import { randomBytes, scryptSync } from 'node:crypto';
import { run, all, one, tx } from './db.mjs';
export { run, all, one, tx } from './db.mjs';
import { seed } from './seed.mjs';
import { totals, round } from '../public/math.js';
export const demo = process.env.DEMO === 'true';
export const token = () => randomBytes(24).toString("hex");
export class Invalid extends Error {
}
export function check(v, msg = "Invalid request") {
    if (!v)
        throw new Invalid(msg);
}
const num = (n, min = 0, max = 1e7) => {
    check(n !== "" &&
        n != null &&
        Number.isFinite(+n) &&
        +n >= min &&
        +n <= max &&
        round(+n) === +n, "Check amount or quantity");
    return +n;
};
const int = (n, min = 1) => {
    check(Number.isInteger(num(n, min)), "Whole numbers required");
    return +n;
};
const str = (x) => {
    check(typeof x === "string" && x.trim() && x.length <= 200, "Required field missing");
    return x.trim();
};
export async function user(email, name, password, role = "customer") {
    check(["customer", "admin", "picker", "cashier"].includes(role) &&
        typeof password === "string" &&
        password.length >= 8 &&
        password.length <= 128 &&
        /^\S+@\S+\.\S+$/.test(email), "Enter email and password (8–128 characters)");
    const salt = token();
    return (await run("insert into users(email,name,role,hash) values(?,?,?,?)", str(email).toLowerCase(), str(name), role, salt + ":" + scryptSync(password, salt, 32).toString("hex"))).lastInsertRowid;
}
const product = async (id) => {
    let p = (await one("select * from products where id=?", int(id)));
    check(p, "Unknown product");
    return p;
};
const lines = async (id) => (await all("select * from lines where oid=?", id));
export async function act(u, a, b, now = Date.now()) {
    let id = u.id;
    const allow = (...roles) => check(roles.includes(u.role), "Access denied");
    if (a === "requestRecipe" || a === "approveRecipe") {
        allow("customer", "admin");
        const draft = (await one("select * from online_recipes where id=?", str(b.id)));
        check(draft, "Recipe not found. Search again.");
        if (a === "requestRecipe") {
            (await run("update online_recipes set requested=1 where id=?", b.id));
            return draft.recipe;
        }
        allow("admin");
        check(!draft.recipe, "Recipe already approved");
        const source = JSON.parse(draft.data), serves = int(b.serves);
        check(Array.isArray(b.mapping) &&
            b.mapping.length === source.ingredients.length &&
            b.mapping.length > 0, "Map every ingredient");
        const amounts = new Map();
        for (const row of b.mapping) {
            const pid = int(row.pid), amount = num(row.amount, 0.01);
            const p = (await one("select * from products where id=? and active=1", pid));
            check(p && row.unit === p.unit, "Product or unit changed. Review again.");
            amounts.set(pid, (amounts.get(pid) || 0) + amount);
        }
        const name = str(b.name);
        check(!(await one("select id from recipes where lower(name)=lower(?)", name)), "Recipe name already exists");
        const rid = Number((await run("insert into recipes(name,serves) values(?,?)", name, serves)).lastInsertRowid);
        for (const [pid, amount] of amounts)
            (await run("insert into ingredients values(?,?,?)", rid, pid, amount));
        (await run("update online_recipes set requested=1,recipe=?,reviewed_by=?,reviewed_at=?,mapping=? where id=?", rid, id, now, JSON.stringify(b.mapping), b.id));
        return rid;
    }
    const available = async (pid) => (await one("select available from usable where pid=?", pid)).available;
    const move = async (pid, kind, qty, field = "stock", delivery = null, saleLine = null) => {
        let unmatched = qty;
        if (kind === "Returned") {
            for (const row of (await all("select * from sale_lots where line=? and restored<qty order by lot", saleLine))) {
                const back = Math.min(unmatched, round(row.qty - row.restored));
                (await run("update lots set remaining=round(remaining+?,2) where id=?", back, row.lot));
                (await run("update sale_lots set restored=round(restored+?,2) where line=? and lot=?", back, saleLine, row.lot));
                unmatched = round(unmatched - back);
                if (!unmatched)
                    break;
            }
        }
        if (field === "stock" && unmatched > 0) {
            const p = (await product(pid));
            (await run("insert into lots(pid,batch,expiry,remaining,delivery,at) values(?,?,?,?,?,?)", pid, delivery ? b.batch : kind, delivery ? b.expiry || "" : p.expiry || "", unmatched, delivery, now));
        }
        if (field === "stock" && qty < 0) {
            let need = -qty;
            for (let lot of (await all("select * from lots where pid=? and remaining>0 order by coalesce(nullif(expiry,''),'9999-12-31'),id", pid))) {
                if (kind === "Sold" &&
                    lot.expiry &&
                    lot.expiry < new Date(now + 21600000).toISOString().slice(0, 10))
                    continue;
                let take = Math.min(lot.remaining, need);
                (await run("update lots set remaining=round(remaining-?,2) where id=?", take, lot.id));
                if (kind === "Sold")
                    (await run("insert into sale_lots(line,lot,qty) values(?,?,?)", saleLine, lot.id, take));
                need = round(need - take);
                if (!need)
                    break;
            }
            check(!need, "Insufficient unexpired stock");
        }
        (await run("update products set " + field + "=round(" + field + "+?,2) where id=?", qty, pid));
        (await run("insert into ledger(pid,kind,qty,actor,at) values(?,?,?,?,?)", pid, kind, qty, id, now));
    };
    const reserve = async (pid, n) => {
        if (!n)
            return;
        const p = (await product(pid));
        check(n <= 0 || (p.active && (await available(pid)) >= n), "Insufficient stock: " + p.name);
        (await move(pid, n > 0 ? "Reserve" : "Release", n, "reserved"));
    };
    let oid = b.oid;
    async function stage(status) {
        (await run("update orders set status=? where id=?", status, oid));
        (await run("insert into history(oid,status,at,actor) values(?,?,?,?)", oid, status, now, id));
    }
    async function applyOffer(items, availablePoints) {
        let campaign = null, points = 0;
        if (b.code) {
            const c = (await one("select * from campaigns where code=? and active=1", str(b.code).toUpperCase())), day = new Date(now + 21600000).toISOString().slice(0, 10);
            check(c &&
                day >= c.start &&
                day <= c.end &&
                totals(items).revenue >= c.minimum &&
                (await one("select count(*) n from orders where campaign=? and status!='Cancelled'", c.id)).n < c.cap, "Offer unavailable or minimum unmet");
            const ids = c.products.split(",").filter(Boolean).map(Number);
            const eligible = items.filter((p) => p.qty > 0 &&
                !p.discount &&
                (!c.category || c.category === p.category) &&
                (!ids.length || ids.includes(p.id)));
            check(eligible.length &&
                (c.kind !== "Bundle" ||
                    (ids.length && eligible.length === ids.length)) &&
                (c.kind !== "Weekend" || [5, 6].includes(new Date(day).getUTCDay())), "No eligible full-price products");
            if (c.kind === "BOGO")
                check(eligible.every((p) => Number.isInteger(p.qty)), "Whole packs required");
            if (c.kind === "Loyalty") {
                points = Math.ceil(c.value);
                check(availablePoints >= points, "Insufficient points");
            }
            for (const p of eligible)
                p.discount = Math.min(p.price, round(c.kind === "BOGO"
                    ? (Math.floor(p.qty / 2) * p.price) / p.qty
                    : c.kind === "Fixed"
                        ? c.value
                        : (p.price * c.value) / 100));
            check(eligible.some((p) => p.discount), "Offer requirements unmet");
            campaign = c.id;
        }
        return { campaign, points };
    }
    if (a === "rate") {
        allow("customer");
        check((await one("select 1 from verified where uid=? and pid=?", id, int(b.pid))), "Purchase required");
        check(int(b.stars) <= 5);
        return (await run("insert or replace into ratings values(?,?,?)", id, b.pid, b.stars));
    }
    if (a === "deleteList") {
        allow("customer");
        check(!["Cart", "Favorites"].includes(b.name));
        return (await run("delete from lists where uid=? and name=?", id, str(b.name)));
    }
    if (a === "brand" || a === "category") {
        allow("admin");
        const table = a === "brand" ? "brands" : "categories";
        const name = str(b.name);
        const prev = b.id
            ? (await one("select * from " + table + " where id=?", int(b.id))) : null;
        if (b.id)
            check(prev);
        if (a === "category") {
            const parent = b.parent ? int(b.parent) : null;
            if (parent)
                check(parent !== prev?.id && (await one("select id from categories where id=? and parent is null", parent)), "Choose a top-level category");
            if (prev)
                check((prev.parent || null) === parent, "Category parent cannot change");
            if (!prev)
                return (await run("insert into categories(name,parent) values(?,?)", name, parent)).lastInsertRowid;
        }
        else if (!prev)
            return (await run("insert into brands(name) values(?)", name)).lastInsertRowid;
        (await run("update " + table + " set name=? where id=?", name, prev.id));
        if (!prev.parent) {
            (await run("update products set " + a + "=? where " + a + "=? collate nocase", name, prev.name));
            if (a === "category")
                (await run("update campaigns set category=? where category=? collate nocase", name, prev.name));
        }
        return prev.id;
    }
    if (a === "save") {
        check(b.name === str(b.name));
        check(b.data && typeof b.data === "object");
        if (b.name === "Cart") {
            check(!Array.isArray(b.data));
            for (const [pid, n] of Object.entries(b.data)) {
                int(pid);
                int(n);
            }
        }
        else {
            check(Array.isArray(b.data));
            for (const l of b.data) {
                if (b.name === "Favorites")
                    int(l);
                else {
                    int(l.pid);
                    int(l.qty);
                }
            }
        }
        allow("customer");
        (await run("insert or replace into lists values(?,?,?)", id, str(b.name), JSON.stringify(b.data)));
        return;
    }
    if (a === "order" || a === "quote") {
        allow("customer");
        if (a === "order" && b.request) {
            const previous = (await one("select oid from confirmations where uid=? and request=?", id, str(b.request)));
            if (previous)
                return previous.oid;
        }
        check(Array.isArray(b.items) && b.items.length && b.items.length <= 300, "Cart is empty");
        let items = (await sequenceMap(b.items, async (x) => {
            const p = (await product(x.pid));
            check(p.active && (await available(p.id)) >= int(x.qty), "Unavailable: " + p.name);
            return { ...p, qty: +x.qty };
        }));
        check(new Set(items.map((p) => p.id)).size === items.length);
        const { campaign, points } = (await applyOffer(items, u.points));
        const { total, tax, saving, gross } = totals(items);
        if (a === "quote")
            return { total, tax, saving, gross };
        if (b.expected !== undefined)
            check(b.expected === total, "Cart prices changed. Review your updated total.");
        check(["Ask", "Allow", "Never"].includes(b.preference));
        if (points)
            (await run("update users set points=points-? where id=?", points, id));
        oid = (await run("insert into orders(uid,status,qr,preference,created,campaign,points) values(?,'Pending',?,?,?,?,?)", id, token(), b.preference, now, campaign, points)).lastInsertRowid;
        if (b.request)
            (await run("insert into confirmations values(?,?,?)", id, b.request, oid));
        (await stage("Pending confirmation"));
        for (const p of items) {
            (await reserve(p.id, p.qty));
            if (campaign && p.discount > 0 && !(await product(p.id)).discount)
                (await run("insert into campaign_lines values(?,?)", oid, p.id));
            (await run("insert into lines(oid,pid,name,category,qty,price,cost,discount,tax,state) values(?,?,?,?,?,?,?,?,?,'Open')", oid, p.id, p.name, p.category, p.qty, p.price, p.cost, p.discount, p.tax));
            (await run("insert into packages values(last_insert_rowid(),?,?,?,?)", p.brand, p.unit, p.size, p.barcode));
        }
        (await stage("Confirmed"));
        (await run("delete from lists where uid=? and name='Cart'", id));
        return oid;
    }
    if ([
        "product",
        "supplier",
        "recipe",
        "removeRecipe",
        "campaign",
        "staff",
        "toggle",
        "stock",
        "purchase",
        "bid",
        "receive",
        "settle",
    ].includes(a)) {
        allow("admin");
        async function save(table, fields) {
            let keys = fields.split(" "), values = keys.map((k) => b[k] ?? "");
            if (b.id) {
                (await run("update " +
                    table +
                    " set " +
                    keys.map((k) => k + "=?").join(",") +
                    " where id=?", ...values, int(b.id)));
                return +b.id;
            }
            return (await run("insert into " +
                table +
                "(" +
                keys.join(",") +
                ") values(" +
                keys.map(() => "?").join(",") +
                ")", ...values)).lastInsertRowid;
        }
        if (a === "staff") {
            check(["picker", "cashier"].includes(b.role));
            if (b.id) {
                const staff = (await one("select * from users where id=? and role in ('picker','cashier')", int(b.id)));
                check(staff && staff.role === b.role, "Cannot change staff role");
                check(/^\S+@\S+\.\S+$/.test(b.email), "Enter email and password (8–128 characters)");
                let hash = staff.hash;
                if (b.password) {
                    check(typeof b.password === "string" &&
                        b.password.length >= 8 &&
                        b.password.length <= 128, "Enter email and password (8–128 characters)");
                    const salt = token();
                    hash = salt + ":" + scryptSync(b.password, salt, 32).toString("hex");
                }
                (await run("update users set name=?,email=?,hash=? where id=?", str(b.name), str(b.email).toLowerCase(), hash, staff.id));
                (await run("delete from sessions where uid=?", staff.id));
                return staff.id;
            }
            return (await user(b.email, b.name, b.password, b.role));
        }
        if (a === "toggle" && (await one("select id from users where role='picker' and active=1 and id=?", b.id))) {
            check(!(await one("select id from orders where picker=? and status in ('Assigned','Picking','Approval')", b.id)), "Complete or reassign open work before suspension");
        }
        if (a === "toggle")
            check((await one("select id from users where id=? and role in ('picker','cashier')", int(b.id))));
        if (a === "toggle")
            return (await run("update users set active=1-active where id=? and role in ('picker','cashier')", int(b.id)));
        if (a === "supplier") {
            str(b.name);
            return (await save("suppliers", "name contact phone email address terms"));
        }
        if (a === "campaign") {
            check([
                "Percent",
                "Fixed",
                "BOGO",
                "Bundle",
                "Weekend",
                "Loyalty",
                "Ramadan",
            ].includes(b.kind));
            check(/^\d{4}-\d\d-\d\d$/.test(b.start) && /^\d{4}-\d\d-\d\d$/.test(b.end), "Set both campaign dates");
            if (b.products)
                for (let pid of b.products.split(","))
                    (await product(pid));
            str(b.name);
            b.code = str(b.code).toUpperCase();
            num(b.value, 0.01, b.kind === "Fixed" ? 1e6 : 100);
            num(b.minimum);
            int(b.cap);
            check(b.start <= b.end);
            num(b.active, 0, 1);
            return (await save("campaigns", "name code kind value category products minimum start end cap active"));
        }
        if (a === "removeRecipe")
            return (await run("delete from recipes where id=?", int(b.id)));
        if (a === "recipe") {
            str(b.name);
            int(b.serves);
            let rid = (await save("recipes", "name serves"));
            (await run("delete from ingredients where recipe=?", rid));
            check(typeof b.items === "string" && b.items.trim() && b.items.length <= 4000, "Map every ingredient");
            for (let row of b.items.split(",")) {
                let [pid, n] = row.split(":");
                (await run("insert into ingredients values(?,?,?)", rid, int(pid), num(n, 0.01)));
            }
            return rid;
        }
        if (a === "product") {
            check(["g", "ml", "pcs", "pack"].includes(b.unit));
            check(!b.expiry || /^\d{4}-\d{2}-\d{2}$/.test(b.expiry));
            if (b.id) {
                const current = (await product(b.id));
                if (current.reserved > 0)
                    check(current.unit === b.unit &&
                        current.size === +b.size &&
                        current.barcode === b.barcode &&
                        current.name === b.name &&
                        current.brand === b.brand, "Cannot change reserved pack details");
            }
            if (b.id && b.previousStock !== undefined)
                check((await product(b.id)).stock === b.previousStock, "Stock changed. Reopen this product.");
            if (b.image) {
                const bytes = Buffer.from(b.image.split(",")[1] || "", "base64");
                check(bytes.subarray(0, 3).toString("hex") === "ffd8ff" ||
                    bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ||
                    (bytes.subarray(0, 4).toString() === "RIFF" &&
                        bytes.subarray(8, 12).toString() === "WEBP"), "Invalid image");
            }
            for (const k of ["name", "brand", "category", "sku", "barcode", "unit"])
                str(b[k]);
            num(b.price, 0.01);
            num(b.cost);
            num(b.size, 0.01);
            num(b.minimum);
            num(b.discount, 0, +b.price);
            num(b.tax, 0, 100);
            num(b.active, 0, 1);
            int(b.supplier);
            check(!b.image ||
                /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(b.image), "Use PNG, JPEG or WebP");
            let old = b.id ? (await product(b.id)).stock : 0;
            let pid = (await save("products", "name brand category sku barcode unit size price cost discount tax minimum aisle shelf supplier expiry active description image"));
            const link = (await one("select c.* from catalog l join categories c on l.category=c.id where l.pid=?", pid));
            check(link && !link.parent, "Choose a top-level category");
            if (b.subcategory !== undefined) {
                const sub = b.subcategory
                    ? (await one("select id from categories where name=? and parent=?", b.subcategory, link.id)) : null;
                check(!b.subcategory || sub, "Choose a matching subcategory");
                (await run("update catalog set subcategory=? where pid=?", sub?.id ?? null, pid));
            }
            if (!b.id)
                (await run("update products set stock=0 where id=?", pid));
            else if (b.expiry !== undefined)
                (await run("update lots set expiry=? where pid=? and delivery is null", b.expiry || "", pid));
            if (old !== +b.stock)
                (await move(pid, b.id ? "Adjustment" : "Opening", round(num(b.stock) - old)));
            return pid;
        }
        if (a === "stock") {
            check([
                "Damaged",
                "Expired",
                "Transfer out",
                "Transfer in",
                "Received",
                "Adjustment",
            ].includes(b.kind));
            (await move((await product(b.pid)).id, b.kind, num(b.qty, 0.01) *
                (["Expired", "Damaged", "Transfer out"].includes(b.kind) ? -1 : 1)));
            return;
        }
        if (a === "bid")
            return (await run("insert into quotes(pid,supplier,cost,at) values(?,?,?,?) on conflict(pid,supplier) do update set cost=excluded.cost,at=excluded.at", int(b.pid), int(b.supplier), num(b.cost, 0.01), now));
        if (a === "purchase")
            return (await run("insert into purchases(pid,supplier,qty,cost,at) values(?,?,?,?,?)", int(b.pid), int(b.supplier), int(b.qty), num(b.cost, 0.01), now)).lastInsertRowid;
        const po = (await one("select * from purchases where id=?", int(b.id)));
        check(po);
        if (a === "settle")
            return (await run("update purchases set paid=? where id=?", round(po.received * po.cost), po.id));
        check(!b.expiry || /^\d{4}-\d{2}-\d{2}$/.test(b.expiry));
        const qty = int(b.qty);
        check(po.received + qty <= po.qty, "Exceeds purchase order");
        const delivery = (await run("insert into deliveries(po,qty,batch,expiry,invoice,at) values(?,?,?,?,?,?)", po.id, qty, str(b.batch), b.expiry || "", str(b.invoice), now));
        (await run("update purchases set received=received+? where id=?", qty, po.id));
        (await move(po.pid, "Received", qty, "stock", delivery.lastInsertRowid));
        return;
    }
    if (a === "shift") {
        allow("cashier");
        return (await run("insert into shifts(cashier,expected,counted,at) values(?,?,?,?)", id, (await expected(id)), num(b.counted), now));
    }
    const o = (await one("select * from orders where id=?", int(oid)));
    check(o, "Order missing");
    const state = async (...s) => check(s.includes(o.status), "Order status changed");
    const owner = () => {
        allow("customer");
        check(o.uid === id, "Access denied");
    };
    if (a === "cancel") {
        if (u.role !== "admin")
            owner();
        (await state("Confirmed", "Assigned", "Picking", "Approval", "Ready"));
        for (let l of (await lines(oid)))
            (await reserve(l.pid, -l.qty));
        (await run("update users set points=points+? where id=?", o.points, o.uid));
        return (await stage("Cancelled"));
    }
    if (a === "release") {
        allow("admin");
        (await state("Assigned", "Picking"));
        (await run("update orders set picker=null where id=?", oid));
        return (await stage("Confirmed"));
    }
    if (a === "assign") {
        allow("admin");
        (await state("Confirmed"));
        const picker = int(b.picker);
        check((await one("select id from users where role='picker' and id=? and active=1", picker)), "Select an active picker");
        (await run("update orders set picker=? where id=?", picker, oid));
        return (await stage("Assigned"));
    }
    if (a === "claim") {
        allow("picker");
        (await state("Confirmed"));
        (await run("update orders set picker=? where id=?", id, oid));
        return (await stage("Assigned"));
    }
    if (a === "coupon") {
        allow("cashier");
        (await state("Ready"));
        check(!o.campaign && b.code, "Only one campaign per order");
        const items = (await lines(oid)).map((l) => ({ ...l, line: l.id, id: l.pid }));
        const { campaign, points } = (await applyOffer(items, 0));
        check(campaign && !points, "Customer must redeem loyalty points");
        for (const p of items)
            (await run("update lines set discount=? where id=?", p.discount, p.line));
        (await run("update orders set campaign=? where id=?", campaign, oid));
        return;
    }
    if (a === "pay") {
        allow("cashier");
        (await state("Ready"));
        const rows = (await lines(oid)), { revenue, tax, total, cogs } = totals(rows);
        check(["Cash", "Card", "bKash", "Nagad", "Mixed"].includes(b.method));
        let cash = b.method === "Cash"
            ? total
            : b.method === "Mixed"
                ? num(b.cash, 0.01, total)
                : 0;
        check(b.method !== "Cash" || num(b.cash) >= total, "Insufficient cash");
        if (b.expected !== undefined)
            check(total === b.expected, "Order adjusted. Check the updated total.");
        (await stage("Payment processing"));
        (await run("insert into payments values(?,?,?,?,?,?,?,?,?)", oid, id, b.method, cash, revenue, cogs, tax, total, now));
        (await run("insert into tender values(?,?,?)", oid, b.method === "Cash" ? +b.cash : cash, b.method === "Cash" ? round(b.cash - total) : 0));
        (await stage("Paid"));
        for (let l of rows)
            if (l.qty) {
                (await reserve(l.pid, -l.qty));
                (await move(l.pid, "Sold", -l.qty, "stock", null, l.id));
            }
        (await run("update users set points=points+? where id=?", Math.floor(revenue / 100), o.uid));
        (await stage("Completed"));
        return b.method === "Cash" ? round(b.cash - total) : 0;
    }
    if (a === "read") {
        owner();
        return (await run("insert or replace into notification_reads select ?,?,max(id) from history where oid=?", id, oid, oid));
    }
    if (["refund", "return", "declineReturn"].includes(a)) {
        (await state("Completed"));
        const remaining = (await all("select l.*,round(l.qty-coalesce(r.qty,0),2) qtyLeft from lines l left join returned_qty r on r.line=l.id where l.oid=?", oid)).map((l) => ({ ...l, qty: l.qtyLeft }))
            .filter((l) => l.qty > 0);
        const before = totals(remaining);
        if (a === "refund") {
            allow("cashier");
            check(!(await one("select id from returns where oid=? and status='Requested'", oid)), "Return already pending");
            const chosen = b.items ?? remaining.map((l) => ({ line: l.id, qty: l.qty }));
            check(Array.isArray(chosen) &&
                chosen.length &&
                new Set(chosen.map((i) => +i.line)).size === chosen.length, "Select items to return");
            for (const item of chosen) {
                const line = remaining.find((l) => l.id === int(item.line));
                check(line, "Invalid return line");
                const quantity = num(item.qty, 0.01, line.qty);
                check(Number.isInteger(quantity) ||
                    quantity === line.qty ||
                    (await product(line.pid)).unit === "g", "Whole packs required");
                line.qty = round(line.qty - quantity);
            }
            check(!o.campaign || remaining.every((l) => !l.qty), "Campaign orders require a full return");
            const amount = round(before.total - totals(remaining).total);
            const cashLeft = (await one("select cash-coalesce((select sum(cash) from returns where oid=? and status='Returned'),0) n from payments where oid=?", oid, oid)).n;
            const rid = (await run("insert into returns(oid,cashier,reason,status,amount,cash,at) values(?,?,?,'Requested',?,?,?)", oid, id, str(b.reason), amount, round(Math.min(amount, Math.max(0, cashLeft))), now)).lastInsertRowid;
            for (const item of chosen)
                (await run("insert into return_lines values(?,?,?)", rid, item.line, item.qty));
            return rid;
        }
        allow("admin");
        const request = (await one("select id from returns where oid=? and status='Requested'", oid));
        check(request && (!b.request || b.request === request.id), "Return request changed");
        (await run("update returns set status=?,at=?,reviewer=? where id=?", a === "return" ? "Returned" : "Declined", now, id, request.id));
        if (a === "declineReturn")
            return;
        for (const item of (await all("select * from return_lines where request=?", request.id))) {
            const l = remaining.find((l) => l.id === item.line);
            check(l && l.qty >= item.qty);
            (await move(l.pid, "Returned", item.qty, "stock", null, l.id));
            l.qty = round(l.qty - item.qty);
        }
        const full = remaining.every((l) => !l.qty);
        (await run("update users set points=max(0,points+?-?) where id=?", full ? o.points : 0, Math.floor(before.revenue / 100) -
            Math.floor(totals(remaining).revenue / 100), o.uid));
        if (full)
            (await stage("Refunded"));
        return;
    }
    if (a === "adjust") {
        allow("cashier", "admin");
        (await state("Ready"));
        const l = (await lines(oid)).find((x) => x.id === b.line);
        check(l && l.state === "Collected" && !o.campaign, "Campaign orders are locked");
        (await reserve(l.pid, round(num(b.qty, 0.01, l.qty) - l.qty)));
        (await run("update lines set qty=? where id=?", b.qty, l.id));
        return;
    }
    if (a === "approve" || a === "reject") {
        owner();
        (await state("Approval"));
    }
    else {
        allow("picker");
        check(o.picker === id, "Not your assignment");
        if (a === "start") {
            (await state("Assigned"));
            return (await stage("Picking"));
        }
        (await state("Picking"));
        if (a === "ready") {
            const rows = (await lines(oid));
            check(rows.every((l) => l.state !== "Open") && rows.some((l) => l.qty > 0), "Resolve all items first or cancel an empty order");
            return (await stage("Ready"));
        }
    }
    let l = (await lines(oid)).find((x) => x.id === b.line);
    check(l && l.state === "Open");
    if (a === "collect") {
        const p = (await product(l.pid));
        check(p.barcode === b.barcode, "Barcode mismatch");
        let qty = b.weight && p.unit === "g" && !o.campaign
            ? round(num(b.weight, 1) / p.size)
            : l.qty;
        check(qty > 0);
        (await reserve(l.pid, round(qty - l.qty)));
        return (await run("update lines set state='Collected',qty=? where id=?", qty, l.id));
    }
    check(["missing", "approve", "reject"].includes(a));
    let alt = a === "approve" ? l.suggestion : a === "missing" ? b.alt : null;
    if (alt) {
        let p = (await product(alt)), old = (await product(l.pid));
        check(!o.campaign &&
            o.preference !== "Never" &&
            (o.preference !== "Allow" ||
                (p.name.toLowerCase() === old.name.toLowerCase() &&
                    p.price - p.discount <= l.price - l.discount)) &&
            p.category === old.category &&
            p.unit === old.unit &&
            p.size === old.size &&
            p.id !== old.id, "Choose an equivalent pack");
        if (a === "missing" && o.preference === "Ask") {
            (await run("update lines set suggestion=? where id=?", p.id, l.id));
            return (await stage("Approval"));
        }
        (await reserve(l.pid, -l.qty));
        (await reserve(p.id, l.qty));
        (await run("insert or replace into packages values(?,?,?,?,?)", l.id, p.brand, p.unit, p.size, p.barcode));
        (await run("update lines set original=name,name=?,category=?,pid=?,price=?,cost=?,discount=?,tax=?,suggestion=null where id=?", p.name, p.category, p.id, p.price, p.cost, p.discount, p.tax, l.id));
    }
    else {
        (await reserve(l.pid, -l.qty));
        (await run("update lines set qty=0,state='Missing',suggestion=null where id=?", l.id));
    }
    if (o.campaign && !alt) {
        (await run("update lines set discount=0 where oid=? and pid in (select pid from campaign_lines where oid=?)", oid, oid));
        (await run("update users set points=points+? where id=?", o.points, o.uid));
        (await run("update orders set campaign=null,points=0 where id=?", oid));
    }
    if (!(await lines(oid)).some((line) => line.qty > 0))
        return (await stage("Cancelled"));
    if (o.status === "Approval")
        (await stage("Picking"));
}
export async function expected(id) {
    return (await one("with cutoff as (select coalesce(max(at),0) t from shifts where cashier=?) select round(coalesce((select sum(cash) from payments,cutoff where cashier=? and at>t),0)-coalesce((select sum(cash) from returns,cutoff where cashier=? and status='Returned' and at>t),0),2) n", id, id, id)).n;
}
export async function initialize() {
    return (await tx(async () => {
        if (!demo && (await one("select id from users where email='admin@demo.local'")))
            throw Error("Use a clean DB for non-demo mode");
        if (!(await one("select id from users limit 1"))) {
            if (demo)
                (await seed(run, user, act));
            else
                (await user(process.env.ADMIN_EMAIL, "Administrator", process.env.ADMIN_PASSWORD, "admin"));
        }
        (await run("insert into lots(pid,batch,expiry,remaining,at) select id,'Opening',expiry,stock,? from products where stock>0 and not exists(select 1 from lots where pid=products.id)", Date.now()));
    }));
}
