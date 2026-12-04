(() => {
    const loginForm = document.querySelector("#admin-login-form");
    const dashboard = document.querySelector("#admin-dashboard");
    const editForm = document.querySelector("#alert-edit-form");
    const addUpdateForm = document.querySelector("#admin-add-update-form");
    const updatesList = document.querySelector("#admin-update-list");
    const status = document.querySelector("#admin-status");
    const saveStatus = document.querySelector("#admin-save-status");
    let csrfToken = "";
    let state = null;

    const categories = {
        informations_complementaires: "Informations complémentaires",
        resultats_analyses: "Résultats des analyses",
        evolution_signal: "Évolution du signal",
        communications_officielles: "Communications officielles"
    };

    const showStatus = (message, isError = false) => {
        status.textContent = message;
        status.classList.toggle("admin-status-error", isError);
    };

    const request = async (url, options = {}) => {
        const headers = new Headers(options.headers || {});
        headers.set("Accept", "application/json");
        if (options.body) headers.set("Content-Type", "application/json");
        if (options.method === "POST" && csrfToken && url !== "/api/admin/login") {
            headers.set("X-CSRF-Token", csrfToken);
        }
        const response = await fetch(url, {
            ...options,
            headers,
            credentials: "same-origin",
            cache: "no-store"
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(result.error || `La requête a échoué (${response.status}).`);
            error.status = response.status;
            throw error;
        }
        return result;
    };

    const dateTimeValue = (value) => value ? value.slice(0, 16) : "";
    const localDateTimeNow = () => {
        const now = new Date();
        now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
        return now.toISOString().slice(0, 16);
    };

    const setField = (name, value) => {
        const field = editForm.elements.namedItem(name);
        if (field) field.value = value || "";
    };

    const fillForm = () => {
        setField("visibility", state.visibility);
        setField("status", state.status);
        setField("analysis_status", state.analysis_status);
        setField("detected_at", dateTimeValue(state.detected_at));
        setField("reference", state.reference);
        setField("message_confidential", state.messages.confidential);
        setField("message_partial", state.messages.partial);
        setField("message_public", state.messages.public);
        addUpdateForm.elements.namedItem("at").value = localDateTimeNow();
        renderUpdates();
    };

    const markDirty = () => {
        saveStatus.textContent = "Modifications non enregistrées.";
    };

    const renderUpdates = () => {
        updatesList.replaceChildren();
        if (!state.updates.length) {
            const empty = document.createElement("li");
            empty.className = "admin-update-empty";
            empty.textContent = "Aucune mise à jour enregistrée.";
            updatesList.append(empty);
            return;
        }

        const updates = [...state.updates].sort((a, b) => new Date(b.at) - new Date(a.at));
        for (const update of updates) {
            const item = document.createElement("li");
            item.className = "admin-update-item";
            const details = document.createElement("div");
            details.className = "admin-update-details";
            const title = document.createElement("h3");
            title.textContent = update.title;
            const summary = document.createElement("p");
            summary.textContent = `${update.at.replace("T", " ")} · ${categories[update.category]}`;
            const description = document.createElement("p");
            description.textContent = update.description;
            details.append(title, summary, description);

            const controls = document.createElement("div");
            controls.className = "admin-update-controls";
            const levelLabel = document.createElement("label");
            levelLabel.className = "admin-field";
            const levelText = document.createElement("span");
            levelText.textContent = "Confidentialité";
            const levelSelect = document.createElement("select");
            for (const level of ["CONFIDENTIEL", "INFORMATION PARTIELLE", "PUBLIC"]) {
                const option = document.createElement("option");
                option.value = level;
                option.textContent = level;
                option.selected = update.level === level;
                levelSelect.append(option);
            }
            levelSelect.addEventListener("change", () => {
                update.level = levelSelect.value;
                markDirty();
            });
            levelLabel.append(levelText, levelSelect);

            const publishLabel = document.createElement("label");
            publishLabel.className = "admin-checkbox";
            const publishInput = document.createElement("input");
            publishInput.type = "checkbox";
            publishInput.checked = update.published;
            publishInput.addEventListener("change", () => {
                update.published = publishInput.checked;
                markDirty();
            });
            const publishText = document.createElement("span");
            publishText.textContent = "Publiée";
            publishLabel.append(publishInput, publishText);

            const removeButton = document.createElement("button");
            removeButton.type = "button";
            removeButton.className = "admin-button admin-button-danger";
            removeButton.textContent = "Supprimer";
            removeButton.addEventListener("click", () => {
                state.updates = state.updates.filter((entry) => entry.id !== update.id);
                renderUpdates();
                markDirty();
            });
            controls.append(levelLabel, publishLabel, removeButton);
            item.append(details, controls);
            updatesList.append(item);
        }
    };

    const loadState = async () => {
        const result = await request("/api/admin/state");
        csrfToken = result.csrf_token;
        state = result.state;
        fillForm();
        loginForm.hidden = true;
        dashboard.hidden = false;
        showStatus("Session administrateur ouverte.");
    };

    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = loginForm.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const password = new FormData(loginForm).get("password");
            const result = await request("/api/admin/login", {
                method: "POST",
                body: JSON.stringify({ password })
            });
            csrfToken = result.csrf_token;
            await loadState();
            loginForm.reset();
        } catch (error) {
            showStatus(error.message, true);
        } finally {
            button.disabled = false;
        }
    });

    editForm.addEventListener("input", markDirty);
    editForm.addEventListener("change", markDirty);
    editForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const fields = new FormData(editForm);
        const nextState = {
            ...state,
            visibility: fields.get("visibility"),
            status: fields.get("status"),
            analysis_status: fields.get("analysis_status"),
            detected_at: fields.get("detected_at"),
            reference: fields.get("reference"),
            messages: {
                confidential: fields.get("message_confidential"),
                partial: fields.get("message_partial"),
                public: fields.get("message_public")
            }
        };
        try {
            const result = await request("/api/admin/state", {
                method: "POST",
                body: JSON.stringify(nextState)
            });
            state = result.state;
            fillForm();
            saveStatus.textContent = `Enregistré le ${new Intl.DateTimeFormat("fr-FR", {
                dateStyle: "medium",
                timeStyle: "short"
            }).format(new Date(state.last_updated))}.`;
            showStatus("L'alerte a été enregistrée.");
        } catch (error) {
            showStatus(error.message, true);
            saveStatus.textContent = "Les changements n'ont pas été enregistrés.";
        }
    });

    addUpdateForm.addEventListener("input", markDirty);
    addUpdateForm.addEventListener("change", markDirty);
    addUpdateForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const fields = new FormData(addUpdateForm);
        state.updates.push({
            id: crypto.randomUUID(),
            at: fields.get("at"),
            title: fields.get("title"),
            description: fields.get("description"),
            category: fields.get("category"),
            level: fields.get("level"),
            published: fields.get("published") === "on"
        });
        renderUpdates();
        addUpdateForm.reset();
        addUpdateForm.elements.namedItem("at").value = localDateTimeNow();
        markDirty();
    });

    document.querySelector("#admin-logout").addEventListener("click", async () => {
        try {
            await request("/api/admin/logout", { method: "POST", body: "{}" });
            csrfToken = "";
            state = null;
            dashboard.hidden = true;
            loginForm.hidden = false;
            showStatus("Session administrateur fermée.");
        } catch (error) {
            showStatus(error.message, true);
        }
    });

    request("/api/admin/session")
        .then((session) => session.authenticated ? loadState() : undefined)
        .catch((error) => showStatus(error.message, true));
})();
