(function () {
  "use strict";

  var API = (window.SITE_CONFIG && window.SITE_CONFIG.apiBase) || "";
  var state = { cfg: null, service: null, date: null, time: null };

  function byId(id) { return document.getElementById(id); }
  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function applyTheme(theme) {
    var style = document.documentElement.style;
    Object.keys(theme || {}).forEach(function (key) {
      style.setProperty("--" + key.replace(/[A-Z]/g, function (c) { return "-" + c.toLowerCase(); }), theme[key]);
    });
  }

  function addDays(dateStr, n) {
    var d = new Date(dateStr + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function arDate(dateStr, opts) {
    return new Intl.DateTimeFormat("ar-EG-u-nu-latn", Object.assign({ timeZone: "UTC" }, opts))
      .format(new Date(dateStr + "T12:00:00Z"));
  }

  function arTime(hhmm) {
    var p = String(hhmm).split(":");
    var d = new Date(Date.UTC(2026, 0, 1, Number(p[0]), Number(p[1])));
    return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
      hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC"
    }).format(d);
  }

  function prettyPhone(p) { return String(p).length === 10 ? "0" + p : String(p); }

  function money(n) {
    return new Intl.NumberFormat("ar-EG-u-nu-latn").format(n) + " ج.م";
  }

  function reveal(id) {
    var el = byId(id);
    if (el && el.classList.contains("hidden")) {
      el.classList.remove("hidden");
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderBrand() {
    var b = state.cfg.business;
    document.title = b.name + " — حجز موعد";
    byId("biz-name").textContent = b.name;
    byId("biz-tagline").textContent = b.tagline || "";
    byId("foot-name").textContent = b.name + " · كل الحقوق محفوظة";
    var logo = byId("logo");
    logo.innerHTML = "";
    if (b.logoUrl) {
      var img = document.createElement("img");
      img.src = b.logoUrl;
      img.alt = b.name;
      logo.appendChild(img);
    } else {
      logo.textContent = b.logoText || b.name.trim().charAt(0);
    }
    var call = byId("call-link");
    call.href = "tel:" + b.phone;
    call.textContent = "اتصل " + b.phone;
    byId("wa-link").href = "https://wa.me/" + b.whatsapp;
  }

  function renderServices() {
    var wrap = byId("services");
    wrap.innerHTML = "";
    state.cfg.services.forEach(function (svc) {
      var card = node("button", "service");
      card.type = "button";
      var head = node("div", "service-head");
      head.appendChild(node("span", "service-name", svc.name));
      head.appendChild(node("span", "service-price", money(svc.price)));
      card.appendChild(head);
      if (svc.desc) card.appendChild(node("p", "service-desc", svc.desc));
      card.appendChild(node("span", "service-meta", svc.duration + " دقيقة"));
      card.addEventListener("click", function () { pickService(svc, card); });
      wrap.appendChild(card);
    });
  }

  function pickService(svc, card) {
    state.service = svc;
    state.date = null;
    state.time = null;
    var cards = document.querySelectorAll(".service");
    for (var i = 0; i < cards.length; i++) cards[i].classList.toggle("selected", cards[i] === card);
    byId("step-time").classList.add("hidden");
    byId("step-form").classList.add("hidden");
    reveal("step-date");
  }

  function renderDates() {
    var wrap = byId("dates");
    wrap.innerHTML = "";
    for (var i = 0; i < state.cfg.daysAhead; i++) {
      var date = addDays(state.cfg.today, i);
      var dow = new Date(date + "T12:00:00Z").getUTCDay();
      var open = !!state.cfg.hours[String(dow)];
      var btn = node("button", "date" + (open ? "" : " off"));
      btn.type = "button";
      btn.disabled = !open;
      btn.setAttribute("data-date", date);
      btn.appendChild(node("span", "dow", i === 0 ? "النهاردة" : arDate(date, { weekday: "short" })));
      btn.appendChild(node("span", "dnum", arDate(date, { day: "numeric", month: "short" })));
      btn.addEventListener("click", (function (d, el) { return function () { pickDate(d, el); }; })(date, btn));
      wrap.appendChild(btn);
    }
  }

  function pickDate(date, btn) {
    state.date = date;
    state.time = null;
    var chips = document.querySelectorAll(".date");
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle("selected", chips[i] === btn);
    byId("step-form").classList.add("hidden");
    reveal("step-time");
    byId("slots-hint").textContent = arDate(date, { weekday: "long", day: "numeric", month: "long" });
    var wrap = byId("slots");
    wrap.innerHTML = "";
    wrap.appendChild(node("p", "muted", "بنحمّل المواعيد…"));

    fetch(API + "/api/availability?date=" + encodeURIComponent(date) + "&service=" + encodeURIComponent(state.service.id))
      .then(function (res) { return res.json(); })
      .then(function (data) { renderSlots(data.slots || []); })
      .catch(function () {
        wrap.innerHTML = "";
        wrap.appendChild(node("p", "error", "تعذر تحميل المواعيد. جرّب تاني."));
      });
  }

  function renderSlots(slots) {
    var wrap = byId("slots");
    wrap.innerHTML = "";
    var free = slots.filter(function (s) { return s.available; });
    if (!free.length) {
      wrap.appendChild(node("p", "muted", "مفيش مواعيد فاضية في اليوم ده. جرّب يوم تاني."));
      return;
    }
    slots.forEach(function (slot) {
      var b = node("button", "slot" + (slot.available ? "" : " off"), arTime(slot.time));
      b.type = "button";
      b.disabled = !slot.available;
      b.addEventListener("click", function () { pickTime(slot.time, b); });
      wrap.appendChild(b);
    });
  }

  function pickTime(time, btn) {
    state.time = time;
    var chips = document.querySelectorAll(".slot");
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle("selected", chips[i] === btn);
    renderSummary(byId("summary"), summaryRows());
    reveal("step-form");
    byId("name").focus({ preventScroll: true });
  }

  function summaryRows() {
    return [
      ["الخدمة", state.service.name],
      ["اليوم", arDate(state.date, { weekday: "long", day: "numeric", month: "long" })],
      ["الميعاد", arTime(state.time)],
      ["السعر", money(state.service.price)]
    ];
  }

  function renderSummary(target, rows) {
    target.innerHTML = "";
    rows.forEach(function (row) {
      var line = node("div", "sum-row");
      line.appendChild(node("span", "sum-k", row[0]));
      line.appendChild(node("span", "sum-v", row[1]));
      target.appendChild(line);
    });
  }

  function formError(msg) {
    var el = byId("form-error");
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function submit(ev) {
    ev.preventDefault();
    byId("form-error").classList.add("hidden");

    var name = byId("name").value.trim();
    var phone = byId("phone").value.trim().replace(/[\s-]/g, "");
    var notes = byId("notes").value.trim();

    if (name.length < 3) return formError("اكتب اسمك (٣ حروف على الأقل).");
    if (!/^(?:\+?20|0)?1[0125]\d{8}$/.test(phone)) return formError("رقم الموبايل مش صح. اكتبه زي 01012345678.");

    var btn = byId("submit-btn");
    btn.disabled = true;
    btn.textContent = "بنحجز…";

    fetch(API + "/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        serviceId: state.service.id,
        date: state.date,
        time: state.time,
        name: name,
        phone: phone,
        notes: notes
      })
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(data.message || "حصلت مشكلة، جرّب تاني.");
          return data;
        });
      })
      .then(function (data) { showDone(data.booking); })
      .catch(function (err) { formError(err.message || "حصلت مشكلة، جرّب تاني."); })
      .then(function () {
        btn.disabled = false;
        btn.textContent = "تأكيد الحجز";
      });
  }

  function showDone(booking) {
    byId("step-form").classList.add("hidden");
    byId("step-time").classList.add("hidden");
    byId("step-date").classList.add("hidden");
    byId("step-service").classList.add("hidden");
    byId("done-text").textContent = "حجزك اتحفظ باسم " + booking.name + "، والمكان هيأكده على " + prettyPhone(booking.phone) + ".";
    renderSummary(byId("done-card"), [
      ["رقم الحجز", booking.id],
      ["الخدمة", booking.service_name],
      ["اليوم", arDate(booking.date, { weekday: "long", day: "numeric", month: "long" })],
      ["الميعاد", arTime(booking.time)],
      ["الحالة", "في انتظار التأكيد"]
    ]);
    var text = "حجز " + booking.id + "\n" + booking.service_name + "\n" +
      arDate(booking.date, { weekday: "long", day: "numeric", month: "long" }) + " — " + arTime(booking.time);
    byId("done-wa").href = "https://wa.me/" + state.cfg.business.whatsapp + "?text=" + encodeURIComponent(text);
    var done = byId("step-done");
    done.classList.remove("hidden");
    done.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function reset() {
    state.service = null;
    state.date = null;
    state.time = null;
    byId("step-done").classList.add("hidden");
    byId("step-form").classList.add("hidden");
    byId("step-time").classList.add("hidden");
    byId("step-date").classList.add("hidden");
    byId("step-service").classList.remove("hidden");
    byId("booking-form").reset();
    var cards = document.querySelectorAll(".service, .date, .slot");
    for (var i = 0; i < cards.length; i++) cards[i].classList.remove("selected");
    byId("step-service").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderInfo() {
    var b = state.cfg.business;
    byId("address").textContent = b.address || "";
    var hours = byId("hours");
    hours.innerHTML = "";
    var names = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
    for (var d = 0; d < 7; d++) {
      var h = state.cfg.hours[String(d)];
      var row = node("div", "hour-row" + (h ? "" : " off"));
      row.appendChild(node("span", "hour-day", names[d]));
      row.appendChild(node("span", "hour-time", h ? arTime(h[0]) + " — " + arTime(h[1]) : "مغلق"));
      hours.appendChild(row);
    }
  }

  function boot() {
    fetch(API + "/api/config", { headers: { accept: "application/json" } })
      .then(function (res) {
        if (!res.ok) throw new Error("config " + res.status);
        return res.json();
      })
      .then(function (cfg) {
        state.cfg = cfg;
        applyTheme(cfg.theme);
        renderBrand();
        renderServices();
        renderDates();
        renderInfo();
        byId("loading").classList.add("hidden");
        byId("app").classList.remove("hidden");
      })
      .catch(function () {
        byId("loading").textContent = "تعذر تحميل بيانات المكان. حدّث الصفحة وجرّب تاني.";
      });
  }

  byId("booking-form").addEventListener("submit", submit);
  byId("again").addEventListener("click", reset);
  boot();
})();
