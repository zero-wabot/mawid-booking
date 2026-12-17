(function () {
  "use strict";

  var API = (window.SITE_CONFIG && window.SITE_CONFIG.apiBase) || "";
  var key = sessionStorage.getItem("mawid_admin_key") || "";
  var view = { status: "", date: "", q: "" };

  function byId(id) { return document.getElementById(id); }
  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function request(path, opts) {
    opts = opts || {};
    var headers = { "x-admin-key": key };
    if (opts.body) headers["content-type"] = "application/json";
    return fetch(API + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.message || data.error || "حصلت مشكلة");
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function arDate(dateStr) {
    return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
      timeZone: "UTC", weekday: "long", day: "numeric", month: "long"
    }).format(new Date(dateStr + "T12:00:00Z"));
  }
  function arTime(hhmm) {
    var p = String(hhmm).split(":");
    return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
      hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC"
    }).format(new Date(Date.UTC(2026, 0, 1, Number(p[0]), Number(p[1]))));
  }
  function prettyPhone(p) { return String(p).length === 10 ? "0" + p : String(p); }
  function money(n) { return new Intl.NumberFormat("ar-EG-u-nu-latn").format(n) + " ج.م"; }

  var LABEL = { pending: "معلّق", confirmed: "مؤكد", cancelled: "ملغي" };

  function showLogin(message) {
    byId("login-card").classList.remove("hidden");
    byId("panel").classList.add("hidden");
    if (message) {
      var el = byId("login-error");
      el.textContent = message;
      el.classList.remove("hidden");
    }
  }

  function showPanel() {
    byId("login-card").classList.add("hidden");
    byId("panel").classList.remove("hidden");
    load();
  }

  function load() {
    var qs = [];
    if (view.status) qs.push("status=" + encodeURIComponent(view.status));
    if (view.date) qs.push("date=" + encodeURIComponent(view.date));
    if (view.q) qs.push("q=" + encodeURIComponent(view.q));

    byId("list").innerHTML = "";
    byId("list").appendChild(node("p", "muted", "بنحمّل…"));

    request("/api/admin/bookings" + (qs.length ? "?" + qs.join("&") : ""))
      .then(function (data) {
        renderStats(data.bookings || [], data.today);
        renderList(data.bookings || [], data.today);
      })
      .catch(function (err) {
        byId("list").innerHTML = "";
        if (err.status === 401) {
          sessionStorage.removeItem("mawid_admin_key");
          key = "";
          showLogin("الكود غلط، جرّب تاني.");
          return;
        }
        byId("list").appendChild(node("p", "error", err.message));
      });
  }

  function renderStats(rows, today) {
    var counts = { total: rows.length, pending: 0, confirmed: 0, today: 0 };
    rows.forEach(function (r) {
      if (r.status === "pending") counts.pending++;
      if (r.status === "confirmed") counts.confirmed++;
      if (r.date === today && r.status !== "cancelled") counts.today++;
    });
    var wrap = byId("stats");
    wrap.innerHTML = "";
    [
      ["حجوزات النهاردة", counts.today],
      ["معلّق", counts.pending],
      ["مؤكد", counts.confirmed],
      ["الإجمالي المعروض", counts.total]
    ].forEach(function (pair) {
      var s = node("div", "stat");
      s.appendChild(node("b", null, String(pair[1])));
      s.appendChild(node("span", null, pair[0]));
      wrap.appendChild(s);
    });
  }

  function renderList(rows, today) {
    var wrap = byId("list");
    wrap.innerHTML = "";
    if (!rows.length) {
      wrap.appendChild(node("p", "muted", "مفيش حجوزات بالفلتر الحالي."));
      return;
    }
    var groups = {};
    rows.forEach(function (r) { (groups[r.date] = groups[r.date] || []).push(r); });

    Object.keys(groups).sort().forEach(function (date) {
      var head = node("div", "day-group", arDate(date) + (date === today ? " · النهاردة" : ""));
      wrap.appendChild(head);
      groups[date].forEach(function (b) { wrap.appendChild(bookingCard(b)); });
    });
  }

  function bookingCard(b) {
    var card = node("div", "booking " + b.status);
    var head = node("div", "b-head");
    head.appendChild(node("span", "b-time", arTime(b.time)));
    var badge = node("span", "badge " + b.status, LABEL[b.status] || b.status);
    head.appendChild(badge);
    card.appendChild(head);

    card.appendChild(node("div", "b-name", b.name));
    var meta = node("div", "b-meta");
    meta.appendChild(document.createTextNode(b.service_name + " · " + money(b.price) + " · "));
    var tel = node("a", null, prettyPhone(b.phone));
    tel.href = "tel:" + prettyPhone(b.phone);
    tel.style.direction = "ltr";
    meta.appendChild(tel);
    meta.appendChild(document.createTextNode(" · " + b.id));
    card.appendChild(meta);

    if (b.notes) card.appendChild(node("div", "b-note", b.notes));

    var actions = node("div", "b-actions");
    var wa = node("a", null, "واتساب");
    wa.href = "https://wa.me/20" + b.phone.replace(/^0/, "");
    wa.target = "_blank";
    wa.rel = "noopener";
    wa.className = "btn ghost";
    wa.style.cssText = "width:auto;min-height:36px;padding:7px 12px;font-size:13.5px";
    actions.appendChild(wa);

    if (b.status !== "confirmed") actions.appendChild(actionBtn(b.id, "confirmed", "تأكيد", "ok"));
    if (b.status !== "cancelled") actions.appendChild(actionBtn(b.id, "cancelled", "إلغاء", "no"));
    if (b.status === "cancelled") actions.appendChild(actionBtn(b.id, "pending", "إرجاع كمعلّق", ""));
    card.appendChild(actions);
    return card;
  }

  function actionBtn(id, status, label, cls) {
    var btn = node("button", cls, label);
    btn.type = "button";
    btn.addEventListener("click", function () {
      btn.disabled = true;
      btn.textContent = "…";
      request("/api/admin/bookings/" + id, { method: "POST", body: JSON.stringify({ status: status }) })
        .then(load)
        .catch(function (err) {
          alert(err.message);
          btn.disabled = false;
          btn.textContent = label;
        });
    });
    return btn;
  }

  byId("login-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var value = byId("key").value.trim();
    if (!value) return;
    key = value;
    request("/api/admin/bookings").then(function () {
      sessionStorage.setItem("mawid_admin_key", key);
      byId("login-error").classList.add("hidden");
      showPanel();
    }).catch(function (err) {
      showLogin(err.status === 401 ? "الكود غلط، جرّب تاني." : err.message);
    });
  });

  byId("f-status").addEventListener("change", function (e) { view.status = e.target.value; load(); });
  byId("f-date").addEventListener("change", function (e) { view.date = e.target.value; load(); });
  byId("f-q").addEventListener("input", function (e) {
    view.q = e.target.value.trim();
    clearTimeout(window.__t);
    window.__t = setTimeout(load, 350);
  });
  byId("refresh").addEventListener("click", load);
  byId("logout").addEventListener("click", function () {
    sessionStorage.removeItem("mawid_admin_key");
    key = "";
    showLogin();
  });

  if (key) showPanel(); else showLogin();
})();
