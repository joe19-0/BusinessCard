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

    // دالة مساعدة للنسخ للحافظة مع بديل للمتصفحات القديمة
    async function copyTextToClipboard(text) {
        try {
            await navigator.clipboard.writeText(text);
        } catch {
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

            await copyTextToClipboard(text);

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

    // 3.5 نسخ الحساب تلقائياً عند الضغط على روابط الدفع المباشر
    document.querySelectorAll("[data-direct-copy]").forEach((link) => {
        link.addEventListener("click", () => {
            const targetId = link.getAttribute("data-direct-copy");
            const targetEl = targetId ? document.getElementById(targetId) : null;
            const msg = link.getAttribute("data-pay-msg") || "تم النسخ وجاري فتح التطبيق";
            if (targetEl) {
                copyTextToClipboard(targetEl.textContent.trim());
            }
            showToast(msg);
        });
    });

    // 4. قراءة جدول مواعيد العمل من HTML (.hours-list) وتحديث حالة المحل ديناميكياً
    const DAY_ALIASES = {
        "0": 0, sun: 0, sunday: 0, "الاحد": 0, "احد": 0,
        "1": 1, mon: 1, monday: 1, "الاثنين": 1, "اثنين": 1,
        "2": 2, tue: 2, tues: 2, tuesday: 2, "الثلاثاء": 2, "ثلاثاء": 2,
        "3": 3, wed: 3, wednesday: 3, "الاربعاء": 3, "اربعاء": 3,
        "4": 4, thu: 4, thur: 4, thurs: 4, thursday: 4, "الخميس": 4, "خميس": 4,
        "5": 5, fri: 5, friday: 5, "الجمعة": 5, "جمعة": 5, "الجمعه": 5, "جمعه": 5,
        "6": 6, sat: 6, saturday: 6, "السبت": 6, "سبت": 6
    };

    const DAY_NAMES_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

    function normalizeArabicToken(text) {
        return text
            .trim()
            .toLowerCase()
            .replace(/[أإآ]/g, "ا");
    }

    function parseDayToken(token) {
        const normalized = normalizeArabicToken(token);
        return Object.prototype.hasOwnProperty.call(DAY_ALIASES, normalized)
            ? DAY_ALIASES[normalized]
            : null;
    }

    function parseDaysAttr(daysAttr) {
        if (!daysAttr) return [];
        const result = new Set();

        daysAttr.split(/[,،]/).forEach((part) => {
            const trimmed = part.trim();
            if (!trimmed) return;

            const rangeMatch = trimmed.split(/\s*(?:-|–|to|إلى|الى)\s*/i);
            if (rangeMatch.length === 2) {
                const startDay = parseDayToken(rangeMatch[0]);
                const endDay = parseDayToken(rangeMatch[1]);
                if (startDay !== null && endDay !== null) {
                    let current = startDay;
                    for (let i = 0; i < 7; i++) {
                        result.add(current);
                        if (current === endDay) break;
                        current = (current + 1) % 7;
                    }
                    return;
                }
            }

            const singleDay = parseDayToken(trimmed);
            if (singleDay !== null) {
                result.add(singleDay);
            }
        });

        return Array.from(result);
    }

    function parseTimeToMinutes(timeStr) {
        if (!timeStr) return null;
        const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(ص|م|am|pm))?$/i);
        if (!match) return null;

        let hours = Number(match[1]);
        const minutes = Number(match[2]);
        const period = match[3] ? match[3].toLowerCase() : "";

        if (minutes < 0 || minutes > 59) return null;

        if (period) {
            if (hours < 1 || hours > 12) return null;
            const isPm = period === "م" || period === "pm";
            hours = (hours % 12) + (isPm ? 12 : 0);
        } else if (hours < 0 || hours > 24 || (hours === 24 && minutes > 0)) {
            return null;
        }

        return hours * 60 + minutes;
    }

    function formatMinutesArabic(totalMinutes) {
        const normalized = ((totalMinutes % 1440) + 1440) % 1440;
        const hours = Math.floor(normalized / 60);
        const minutes = normalized % 60;
        const period = hours >= 12 ? "م" : "ص";
        const hour12 = hours % 12 || 12;
        return `${String(hour12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${period}`;
    }

    function loadScheduleFromDom() {
        const scheduleByDay = Array.from({ length: 7 }, () => ({
            closed: false,
            open24: false,
            shifts: []
        }));

        const items = document.querySelectorAll(".hours-list li[data-days]");
        items.forEach((li) => {
            const days = parseDaysAttr(li.getAttribute("data-days"));
            if (!days.length) return;

            const isClosed = li.getAttribute("data-closed") === "true";
            const isOpen24 = li.getAttribute("data-open-24") === "true";
            const isOverride = li.getAttribute("data-override") === "true";
            const strongEl = li.querySelector("strong");

            if (isClosed) {
                days.forEach((d) => {
                    scheduleByDay[d] = { closed: true, open24: false, shifts: [] };
                });
                if (strongEl) strongEl.textContent = "مغلق";
                return;
            }

            if (isOpen24) {
                days.forEach((d) => {
                    if (isOverride) scheduleByDay[d].shifts = [];
                    scheduleByDay[d].closed = false;
                    scheduleByDay[d].open24 = true;
                });
                if (strongEl) strongEl.textContent = "مفتوح 24 ساعة";
                return;
            }

            const openRaw = parseTimeToMinutes(li.getAttribute("data-open"));
            const closeRaw = parseTimeToMinutes(li.getAttribute("data-close"));
            if (openRaw === null || closeRaw === null) return;

            const openMinutes = openRaw % 1440;
            // منتصف الليل "00:00" أو "24:00" يعني نهاية اليوم الحالي (1440 دقيقة)
            const closeMinutes = closeRaw === 0 ? 1440 : closeRaw;
            const isOvernight = closeMinutes < openMinutes;

            const openLabel = formatMinutesArabic(openMinutes);
            const closeLabel = formatMinutesArabic(closeMinutes);
            if (strongEl) {
                strongEl.textContent = `${openLabel} – ${closeLabel}`;
            }

            days.forEach((d) => {
                if (isOverride) {
                    scheduleByDay[d] = { closed: false, open24: false, shifts: [] };
                } else {
                    scheduleByDay[d].closed = false;
                }
                scheduleByDay[d].shifts.push({
                    openMinutes,
                    closeMinutes,
                    isOvernight,
                    openLabel,
                    closeLabel
                });
            });
        });

        scheduleByDay.forEach((dayInfo) => {
            dayInfo.shifts.sort((a, b) => a.openMinutes - b.openMinutes);
        });

        return scheduleByDay;
    }

    function getCafeStatus(scheduleByDay, now = new Date()) {
        const today = now.getDay();
        const prevDay = (today + 6) % 7;
        const minutesNow = now.getHours() * 60 + now.getMinutes();

        const prevDayInfo = scheduleByDay[prevDay];
        if (!prevDayInfo.closed) {
            const overnightShift = prevDayInfo.shifts.find(
                (shift) => shift.isOvernight && minutesNow < shift.closeMinutes
            );
            if (overnightShift) {
                return {
                    isOpen: true,
                    text: `مفتوح الآن • يغلق ${overnightShift.closeLabel}`
                };
            }
        }

        const todayInfo = scheduleByDay[today];
        if (!todayInfo.closed) {
            if (todayInfo.open24) {
                return {
                    isOpen: true,
                    text: "مفتوح الآن • مفتوح 24 ساعة"
                };
            }

            const activeShift = todayInfo.shifts.find((shift) =>
                shift.isOvernight
                    ? minutesNow >= shift.openMinutes
                    : minutesNow >= shift.openMinutes && minutesNow < shift.closeMinutes
            );
            if (activeShift) {
                return {
                    isOpen: true,
                    text: `مفتوح الآن • يغلق ${activeShift.closeLabel}`
                };
            }

            const upcomingToday = todayInfo.shifts.find((shift) => shift.openMinutes > minutesNow);
            if (upcomingToday) {
                return {
                    isOpen: false,
                    text: `مغلق حاليًا • يفتح ${upcomingToday.openLabel}`
                };
            }
        }

        for (let offset = 1; offset <= 7; offset++) {
            const targetDay = (today + offset) % 7;
            const targetInfo = scheduleByDay[targetDay];
            if (targetInfo.closed) continue;

            if (targetInfo.open24 || targetInfo.shifts.length > 0) {
                const openLabel = targetInfo.open24
                    ? formatMinutesArabic(0)
                    : targetInfo.shifts[0].openLabel;
                const dayPrefix = offset === 1 ? "غدًا " : `${DAY_NAMES_AR[targetDay]} `;
                return {
                    isOpen: false,
                    text: `مغلق حاليًا • يفتح ${dayPrefix}${openLabel}`
                };
            }
        }

        return {
            isOpen: false,
            text: "مغلق حاليًا"
        };
    }

    const cafeSchedule = loadScheduleFromDom();

    function updateOpenStatus() {
        const status = getCafeStatus(cafeSchedule);
        const dot = document.getElementById("statusDot");
        const statusText = document.getElementById("statusText");
        if (!dot || !statusText) return;

        dot.classList.toggle("closed", !status.isOpen);
        statusText.textContent = status.text;
    }

    updateOpenStatus();
    setInterval(updateOpenStatus, 60000);

    // 5. التحكم في النوافذ المنبثقة (Modals)
    function openModal(id) {
        const modal = document.getElementById(id);
        if (!modal) return;
        modal.classList.add("open");
        modal.setAttribute("aria-hidden", "false");
    }
    function closeModal(id) {
        const modal = document.getElementById(id);
        if (!modal) return;
        modal.classList.remove("open");
        modal.setAttribute("aria-hidden", "true");
    }

    document.getElementById("hoursModalBtn").addEventListener("click", () => openModal("hoursModal"));
    document.getElementById("menuModalBtn").addEventListener("click", () => openModal("menuModal"));

    document.querySelectorAll(".close-modal").forEach((btn) => {
        btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close")));
    });

    document.querySelectorAll(".modal").forEach((modal) => {
        modal.addEventListener("click", (e) => {
            if (e.target === modal) closeModal(modal.id);
        });
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            document.querySelectorAll(".modal.open").forEach((modal) => closeModal(modal.id));
        }
    });

    // صندوق المنيو: إظهار وإخفاء صورة المنيو أسفل الصندوق + نافذة التكبير
    const menuBox = document.getElementById("menuBox");
    const menuToggleBtn = document.getElementById("menuToggleBtn");
    const menuPhotoPanel = document.getElementById("menuPhotoPanel");
    const menuToggleLabel = document.getElementById("menuToggleLabel");
    const menuToggleHint = document.getElementById("menuToggleHint");
    const menuPhotoZoomBtn = document.getElementById("menuPhotoZoomBtn");
    const menuZoomBtn = document.getElementById("menuZoomBtn");

    if (menuBox && menuToggleBtn && menuPhotoPanel) {
        menuToggleBtn.addEventListener("click", () => {
            const isOpen = menuPhotoPanel.classList.toggle("is-open");
            menuBox.classList.toggle("is-open", isOpen);
            menuToggleBtn.setAttribute("aria-expanded", String(isOpen));
            menuPhotoPanel.setAttribute("aria-hidden", String(!isOpen));

            if (menuToggleLabel) {
                menuToggleLabel.textContent = isOpen ? "إخفاء" : "عرض";
            }
            if (menuToggleHint) {
                menuToggleHint.textContent = isOpen
                    ? "اضغط لإخفاء صورة المنيو"
                    : "اضغط هنا لعرض صورة المنيو الكاملة";
            }
        });
    }

    [menuPhotoZoomBtn, menuZoomBtn].forEach((btn) => {
        if (btn) {
            btn.addEventListener("click", () => openModal("menuImageModal"));
        }
    });

    // إظهار وإخفاء QR Code تحت انستا باي والمحفظة بسلاسة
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

            const willOpen = !panel.classList.contains("is-open");
            if (willOpen) {
                const img = panel.querySelector(".inline-qr-img");
                if (img && qrValue && img.dataset.qrEncoded !== qrValue) {
                    if (window.BusinessCardQR && typeof window.BusinessCardQR.createQrSvgDataUri === "function") {
                        img.src = window.BusinessCardQR.createQrSvgDataUri(qrValue);
                    } else {
                        img.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrValue)}`;
                    }
                    img.dataset.qrEncoded = qrValue;
                }
                panel.classList.add("is-open");
                panel.setAttribute("aria-hidden", "false");
                btn.setAttribute("aria-expanded", "true");
                if (labelSpan) labelSpan.textContent = "إخفاء QR كود";
            } else {
                panel.classList.remove("is-open");
                panel.setAttribute("aria-hidden", "true");
                btn.setAttribute("aria-expanded", "false");
                if (labelSpan) {
                    labelSpan.textContent = qrLabel ? `إظهار QR كود ${qrLabel}` : "إظهار QR كود";
                }
            }
        });
    });

    // حركات ظهور العناصر احترافية عند التمرير
    const revealSections = document.querySelectorAll(".reveal-section");
    if (revealSections.length) {
        if ("IntersectionObserver" in window) {
            const revealObserver = new IntersectionObserver(
                (entries, observer) => {
                    entries.forEach((entry) => {
                        if (entry.isIntersecting) {
                            entry.target.classList.add("is-visible");
                            observer.unobserve(entry.target);
                        }
                    });
                },
                { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }
            );
            revealSections.forEach((section) => revealObserver.observe(section));
        } else {
            revealSections.forEach((section) => section.classList.add("is-visible"));
        }
    }
});