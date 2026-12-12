document.addEventListener("DOMContentLoaded", () => {
    // 2. إشعار النسخ (Toast)
    const toast = document.getElementById("toast");
    let toastTimer;
    function showToast(message) {
        toast.textContent = message;
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 2500);
    }

    // 3. نسخ أرقام InstaPay والمحفظة
    document.querySelectorAll(".copy-btn").forEach((btn) => {
        let resetTimer;
        btn.addEventListener("click", async () => {
            const targetId = btn.getAttribute("data-copy");
            const msg = btn.getAttribute("data-msg") || "تم النسخ بنجاح";
            const targetEl = document.getElementById(targetId);
            if (!targetEl) return;
            const text = targetEl.textContent.trim();

            try {
                await navigator.clipboard.writeText(text);
            } catch {
                // بديل للمتصفحات القديمة
                const temp = document.createElement("textarea");
                temp.value = text;
                temp.setAttribute("readonly", "");
                temp.style.position = "absolute";
                temp.style.left = "-9999px";
                document.body.appendChild(temp);
                temp.select();
                document.execCommand("copy");
                document.body.removeChild(temp);
            }

            showToast(msg);
            const icon = btn.querySelector("i");
            const label = btn.querySelector("span");
            btn.classList.add("is-copied");
            if (icon) icon.className = "fa-solid fa-check";
            if (label) label.textContent = "تم النسخ";

            clearTimeout(resetTimer);
            resetTimer = setTimeout(() => {
                btn.classList.remove("is-copied");
                if (icon) icon.className = "fa-regular fa-copy";
                if (label) label.textContent = "نسخ";
            }, 1800);
        });
    });

    // 4. تحديث حالة المحل تلقائياً (مفتوح من 9 صباحاً حتى 12 منتصف الليل)
    function updateOpenStatus() {
        const now = new Date();
        const hour = now.getHours();
        const isOpen = hour >= 9 && hour < 24;
        const dot = document.getElementById("statusDot");
        const statusText = document.getElementById("statusText");

        if (isOpen) {
            dot.classList.remove("closed");
            statusText.textContent = "مفتوح الآن • يغلق 12:00 ص";
        } else {
            dot.classList.add("closed");
            statusText.textContent = "مغلق حاليًا • يفتح 9:00 ص";
        }
    }
    updateOpenStatus();

    // 5. التحكم في النوافذ المنبثقة (Modals)
    function openModal(id) {
        document.getElementById(id).classList.add("open");
    }
    function closeModal(id) {
        document.getElementById(id).classList.remove("open");
    }

    document.getElementById("hoursModalBtn").addEventListener("click", () => openModal("hoursModal"));
    document.getElementById("menuModalBtn").addEventListener("click", () => openModal("menuModal"));

    document.querySelectorAll(".close-modal").forEach((btn) => {
        btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close")));
    });

    document.querySelectorAll(".modal").forEach((modal) => {
        modal.addEventListener("click", (e) => {
            if (e.target === modal) modal.classList.remove("open");
        });
    }); 

    // إظهار وإخفاء QR Code تحت انستا باي والمحفظة
    document.querySelectorAll(".qr-toggle-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            const panelId = btn.getAttribute("data-qr-target");
            const sourceId = btn.getAttribute("data-qr-source");
            const sourceEl = sourceId ? document.getElementById(sourceId) : null;
            const qrValue = sourceEl
                ? sourceEl.textContent.trim()
                : (btn.getAttribute("data-qr-value") || "").trim();
            const qrLabel = btn.getAttribute("data-qr-label") || "";
            const panel = document.getElementById(panelId);
            const labelSpan = btn.querySelector(".qr-btn-text") || btn.querySelector("span");
            if (!panel) return;

            const isHidden = panel.hasAttribute("hidden");
            if (isHidden) {
                const img = panel.querySelector(".inline-qr-img");
                if (img && qrValue && img.dataset.qrEncoded !== qrValue) {
                    if (window.BusinessCardQR && typeof window.BusinessCardQR.createQrSvgDataUri === "function") {
                        img.src = window.BusinessCardQR.createQrSvgDataUri(qrValue);
                    } else {
                        img.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrValue)}`;
                    }
                    img.dataset.qrEncoded = qrValue;
                }
                panel.removeAttribute("hidden");
                btn.setAttribute("aria-expanded", "true");
                if (labelSpan) labelSpan.textContent = "إخفاء QR كود";
            } else {
                panel.setAttribute("hidden", "");
                btn.setAttribute("aria-expanded", "false");
                if (labelSpan) {
                    labelSpan.textContent = qrLabel ? `إظهار QR كود ${qrLabel}` : "إظهار QR كود";
                }
            }
        });
    });
});