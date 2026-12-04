(() => {
    const categoryNames = {
        informations_complementaires: "Informations complémentaires",
        resultats_analyses: "Résultats des analyses",
        evolution_signal: "Évolution du signal",
        communications_officielles: "Communications officielles"
    };

    const formatDate = (value) => {
        if (!value) return "Non communiqué";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "Non communiqué";
        return new Intl.DateTimeFormat("fr-FR", {
            dateStyle: "medium",
            timeStyle: "short"
        }).format(date);
    };

    const updateText = (selector, value) => {
        const element = document.querySelector(selector);
        if (element) element.textContent = value || "Non communiqué";
    };

    const renderUpdates = (updates) => {
        const history = document.querySelector("#alert-history-list");
        const categories = document.querySelectorAll("[data-alert-category]");
        if (!history) return;
        const orderedUpdates = [...updates].sort(
            (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()
        );

        history.replaceChildren();
        for (const section of categories) {
            section.replaceChildren(
                Object.assign(document.createElement("h3"), {
                    textContent: categoryNames[section.dataset.alertCategory]
                })
            );
            const empty = document.createElement("p");
            empty.className = "signal-empty";
            empty.textContent = "Aucune information publique disponible dans cette rubrique.";
            section.append(empty);
        }

        if (!orderedUpdates.length) {
            const empty = document.createElement("li");
            empty.className = "signal-empty";
            empty.textContent = "Aucune mise à jour n'a été publiée.";
            history.append(empty);
            return;
        }

        for (const update of orderedUpdates) {
            const item = document.createElement("li");
            item.className = "signal-history-item";
            const heading = document.createElement("div");
            heading.className = "signal-history-heading";
            const title = document.createElement("h3");
            title.textContent = update.title;
            const date = document.createElement("time");
            date.dateTime = update.at;
            date.textContent = formatDate(update.at);
            const level = document.createElement("span");
            level.className = "signal-history-level";
            level.textContent = update.level;
            heading.append(title, date, level);

            const description = document.createElement("p");
            description.textContent = update.description;
            item.append(heading, description);
            history.append(item);

            const category = document.querySelector(
                `[data-alert-category="${update.category}"]`
            );
            if (category) {
                const empty = category.querySelector(".signal-empty");
                if (empty) empty.remove();
                const entry = document.createElement("p");
                entry.className = "signal-category-entry";
                entry.textContent = update.description;
                category.append(entry);
            }
        }
    };

    const render = (alert) => {
        const visibility = alert.visibility;
        const visibilityBadge = document.querySelector("#alert-visibility");
        const pending = document.querySelector("#alert-pending");
        const pendingMessage = document.querySelector("#alert-pending-message");

        updateText("#alert-status", alert.status);
        updateText("#alert-message", alert.message);
        if (visibilityBadge) {
            visibilityBadge.textContent = visibility;
            visibilityBadge.className = `signal-visibility signal-visibility-${visibility === "PUBLIC" ? "public" : visibility === "INFORMATION PARTIELLE" ? "partial" : "confidential"}`;
        }

        const metadata = alert.metadata || {};
        updateText("#alert-detected-at", formatDate(metadata.detected_at));
        updateText("#alert-analysis-status", metadata.analysis_status);
        updateText("#alert-last-updated", formatDate(metadata.last_updated));
        updateText("#alert-reference", metadata.reference);

        if (pending) pending.hidden = visibility === "PUBLIC";
        if (pendingMessage) {
            pendingMessage.textContent = visibility === "CONFIDENTIEL"
                ? "Certaines informations relatives à cet événement ne sont pas encore disponibles au public. Cette section sera actualisée dès que leur publication sera autorisée."
                : "Certaines informations restent confidentielles. Seuls les éléments validés pour publication sont affichés.";
        }
        renderUpdates(Array.isArray(alert.updates) ? alert.updates : []);
    };

    const sync = async () => {
        const syncStatus = document.querySelector("#alert-sync-state");
        try {
            const response = await fetch("/api/alert", {
                cache: "no-store",
                headers: { Accept: "application/json" }
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            render(await response.json());
            if (syncStatus) syncStatus.textContent = "Informations publiques actualisées.";
        } catch {
            if (syncStatus) {
                syncStatus.textContent = "Mise à jour indisponible. Les informations affichées peuvent ne pas être à jour.";
            }
        }
    };

    sync();
})();
