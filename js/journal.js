(() => {
    const storageKey = "aurora-journal-incidents-v1";
    const initialIncident = {
        id: "EVT02-B",
        dateLabel: "03/12/79 à 11h01",
        sortDate: "1979-12-03T11:01:00",
        equipment: "Capteur thermique module 3",
        estimate: "4 heures estimées",
        nature: "Panne capteur",
        description: "Défaillance du capteur thermique (élément redondant).",
        severity: "Faible",
        status: "En cours",
        resolution: "Intervention technique en cours. La résolution définitive n'est pas encore confirmée."
    };

    const rows = document.getElementById("incident-rows");
    const queryFilter = document.getElementById("filter-query");
    const severityFilter = document.getElementById("filter-severity");
    const statusFilter = document.getElementById("filter-status");
    const dialog = document.getElementById("incident-dialog");
    const addDialog = document.getElementById("add-incident-dialog");
    const addForm = document.getElementById("add-incident-form");
    const addError = document.getElementById("add-incident-error");
    const newStatus = document.getElementById("new-status");
    const resolvedFields = document.getElementById("new-resolved-fields");
    const details = document.getElementById("incident-details");
    const resolutionForm = document.getElementById("resolution-form");
    const dialogActions = document.getElementById("dialog-actions");
    const message = document.getElementById("journal-message");
    let incidents = [initialIncident];
    let removedIncidentIds = new Set();
    let activeIncidentId = null;
    let journalUpdated = new Date();

    function loadIncidents() {
        try {
            const stored = localStorage.getItem(storageKey);
            if (!stored) return;
            const saved = JSON.parse(stored);
            if (!Array.isArray(saved.incidents)) throw new Error("Format de journal invalide.");
            if (saved.deletedIds !== undefined
                && (!Array.isArray(saved.deletedIds) || !saved.deletedIds.every(id => typeof id === "string"))) {
                throw new Error("La liste des suppressions enregistrées est invalide.");
            }
            removedIncidentIds = new Set(saved.deletedIds || []);
            if (!saved.incidents.every(incident => incident && typeof incident === "object")) {
                throw new Error("Une entrée du journal est invalide.");
            }
            const savedIncident = saved.incidents.find(incident => incident.id === initialIncident.id);
            if (savedIncident) {
                if (!["En cours", "Résolu"].includes(savedIncident.status)) {
                    throw new Error("Statut d'incident invalide.");
                }
            }
            const additionalIncidents = saved.incidents.filter(incident => incident.id !== initialIncident.id);
            if (additionalIncidents.some(incident => !isValidSavedIncident(incident))) {
                throw new Error("Une entrée enregistrée contient des informations invalides.");
            }
            incidents = [
                ...(removedIncidentIds.has(initialIncident.id)
                    ? []
                    : [savedIncident ? { ...initialIncident, ...savedIncident } : initialIncident]),
                ...additionalIncidents
            ];
            if (saved.updatedAt) {
                const updatedAt = new Date(saved.updatedAt);
                if (Number.isNaN(updatedAt.getTime())) throw new Error("Date de mise à jour invalide.");
                journalUpdated = updatedAt;
            }
        } catch (error) {
            message.textContent = `Le journal enregistré n'a pas pu être chargé : ${error.message}`;
        }
    }

    function isValidSavedIncident(incident) {
        return typeof incident.id === "string"
            && incident.id.startsWith("EVT-")
            && typeof incident.dateLabel === "string"
            && typeof incident.sortDate === "string"
            && !Number.isNaN(new Date(incident.sortDate).getTime())
            && typeof incident.equipment === "string"
            && typeof incident.estimate === "string"
            && typeof incident.nature === "string"
            && typeof incident.description === "string"
            && ["Faible", "Moyenne", "Haute"].includes(incident.severity)
            && ["En cours", "Résolu"].includes(incident.status)
            && typeof incident.resolution === "string"
            && (incident.status !== "Résolu"
                || (typeof incident.resolvedAt === "string" && !Number.isNaN(new Date(incident.resolvedAt).getTime())));
    }

    function saveIncidents(nextIncidents) {
        const updatedAt = new Date();
        try {
            localStorage.setItem(storageKey, JSON.stringify({
                incidents: nextIncidents,
                deletedIds: [...removedIncidentIds],
                updatedAt: updatedAt.toISOString()
            }));
        } catch (error) {
            message.textContent = `La mise à jour n'a pas pu être enregistrée : ${error.message}`;
            return false;
        }
        incidents = nextIncidents;
        journalUpdated = updatedAt;
        return true;
    }

    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, character => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[character]);
    }

    function render() {
        const query = queryFilter.value.trim().toLocaleLowerCase("fr");
        const filtered = incidents
            .filter(incident => {
                const searchText = `${incident.id} ${incident.equipment}`.toLocaleLowerCase("fr");
                return searchText.includes(query)
                    && (!severityFilter.value || incident.severity === severityFilter.value)
                    && (!statusFilter.value || incident.status === statusFilter.value);
            })
            .sort((a, b) => new Date(b.sortDate) - new Date(a.sortDate));

        rows.innerHTML = filtered.map(incident => `
            <tr>
                <td data-label="ID de l'incident"><button class="journal-id" type="button" data-open-incident="${escapeHtml(incident.id)}">${escapeHtml(incident.id)} <span aria-hidden="true">↗</span></button></td>
                <td data-label="Date et heure">${escapeHtml(incident.dateLabel)}</td>
                <td data-label="Équipement concerné">${escapeHtml(incident.equipment)}</td>
                <td data-label="Durée estimée">${escapeHtml(incident.estimate)}</td>
                <td data-label="Nature">${escapeHtml(incident.nature)}</td>
                <td data-label="Description précise">${escapeHtml(incident.description)}</td>
                <td data-label="Gravité"><span class="journal-badge severity-${incident.severity.toLocaleLowerCase("fr")}">${escapeHtml(incident.severity)}</span></td>
                <td data-label="Statut"><span class="journal-badge status-${incident.status === "Résolu" ? "resolved" : "ongoing"}">${escapeHtml(incident.status)}</span></td>
                <td data-label="Résolution">${escapeHtml(incident.resolution)}</td>
                <td data-label="Action"><button class="journal-delete" type="button" data-delete-incident="${escapeHtml(incident.id)}" aria-label="Supprimer l'incident ${escapeHtml(incident.id)}">Supprimer</button></td>
            </tr>`).join("");
        document.getElementById("empty-results").hidden = filtered.length !== 0;
        document.getElementById("mission-count").textContent = `${incidents.length} incident${incidents.length > 1 ? "s" : ""} suivi${incidents.length > 1 ? "s" : ""}`;
        const activeCount = incidents.filter(incident => incident.status === "En cours").length;
        const resolvedCount = incidents.length - activeCount;
        document.getElementById("mission-status").textContent = incidents.length === 0
            ? "Aucun incident enregistré"
            : activeCount
                ? `Suivi technique en cours · ${activeCount} incident${activeCount > 1 ? "s" : ""} à suivre${resolvedCount ? ` · ${resolvedCount} résolu${resolvedCount > 1 ? "s" : ""}` : ""}`
                : "Tous les incidents enregistrés sont résolus";
        document.getElementById("journal-updated").dateTime = journalUpdated.toISOString();
        document.getElementById("journal-updated").textContent = new Intl.DateTimeFormat("fr-FR", {
            dateStyle: "long",
            timeStyle: "short"
        }).format(journalUpdated);
    }

    function addDetail(label, value) {
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = label;
        description.textContent = value;
        details.append(term, description);
    }

    function openIncident(id) {
        const incident = incidents.find(item => item.id === id);
        if (!incident) return;
        activeIncidentId = id;
        document.getElementById("dialog-title").textContent = incident.id;
        details.replaceChildren();
        [
            ["Date et heure", incident.dateLabel],
            ["Équipement concerné", incident.equipment],
            ["Durée estimée", incident.estimate],
            ["Nature", incident.nature],
            ["Description précise", incident.description],
            ["Gravité", incident.severity],
            ["Statut", incident.status],
            ["Résolution", incident.resolution]
        ].forEach(([label, value]) => addDetail(label, value));
        if (incident.status === "Résolu") {
            addDetail("Date et heure de résolution", new Intl.DateTimeFormat("fr-FR", {
                dateStyle: "short",
                timeStyle: "short"
            }).format(new Date(incident.resolvedAt)));
            if (incident.equipmentOperational) {
                addDetail("État de l'équipement", "Équipement de nouveau opérationnel (confirmé).");
            }
        }
        resolutionForm.hidden = true;
        dialogActions.hidden = incident.status === "Résolu";
        resolutionForm.reset();
        dialog.showModal();
    }

    function formatDateLabel(date) {
        return `${new Intl.DateTimeFormat("fr-FR").format(date)} à ${new Intl.DateTimeFormat("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23"
        }).format(date).replace(":", "h")}`;
    }

    function formatLocalDateInput(date) {
        const pad = value => String(value).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    function createIncidentId() {
        const prefix = `EVT-${Date.now().toString(36).toUpperCase()}`;
        let id = prefix;
        let suffix = 1;
        while (incidents.some(incident => incident.id === id)) {
            id = `${prefix}-${suffix}`;
            suffix += 1;
        }
        return id;
    }

    document.getElementById("incident-filters").addEventListener("submit", event => event.preventDefault());
    [queryFilter, severityFilter, statusFilter].forEach(filter => {
        filter.addEventListener("input", render);
        filter.addEventListener("change", render);
    });
    rows.addEventListener("click", event => {
        const button = event.target.closest("[data-open-incident]");
        if (button) openIncident(button.dataset.openIncident);
    });
    rows.addEventListener("click", event => {
        const button = event.target.closest("[data-delete-incident]");
        if (!button) return;
        const incident = incidents.find(item => item.id === button.dataset.deleteIncident);
        if (!incident || !window.confirm(`Supprimer définitivement l'incident ${incident.id} du journal ?`)) return;

        const previousRemovedIds = removedIncidentIds;
        if (incident.id === initialIncident.id) {
            removedIncidentIds = new Set(removedIncidentIds);
            removedIncidentIds.add(incident.id);
        }
        if (!saveIncidents(incidents.filter(item => item.id !== incident.id))) {
            removedIncidentIds = previousRemovedIds;
            return;
        }
        if (activeIncidentId === incident.id && dialog.open) dialog.close();
        render();
        message.textContent = `L'incident ${incident.id} a été supprimé du journal.`;
    });
    document.querySelector("#incident-dialog .journal-close").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", event => {
        if (event.target === dialog) dialog.close();
    });
    document.getElementById("start-resolution").addEventListener("click", () => {
        dialogActions.hidden = true;
        resolutionForm.hidden = false;
        document.getElementById("resolution-date").focus();
    });
    document.getElementById("cancel-resolution").addEventListener("click", () => {
        resolutionForm.hidden = true;
        dialogActions.hidden = false;
    });
    resolutionForm.addEventListener("submit", event => {
        event.preventDefault();
        if (!resolutionForm.reportValidity()) return;
        const incident = incidents.find(item => item.id === activeIncidentId);
        if (!incident || incident.status !== "En cours") return;
        const resolvedAt = new Date(document.getElementById("resolution-date").value);
        if (Number.isNaN(resolvedAt.getTime())) {
            message.textContent = "Veuillez saisir une date et une heure de résolution valides.";
            return;
        }
        const updatedIncident = {
            ...incident,
            status: "Résolu",
            resolvedAt: resolvedAt.toISOString(),
            resolution: document.getElementById("resolution-summary").value.trim(),
            equipmentOperational: document.getElementById("equipment-operational").checked
        };
        if (!updatedIncident.resolution) {
            message.textContent = "Le résumé de la solution appliquée est obligatoire.";
            return;
        }
        const nextIncidents = incidents.map(item => item.id === activeIncidentId ? updatedIncident : item);
        if (!saveIncidents(nextIncidents)) return;
        message.textContent = `L'incident ${updatedIncident.id} est marqué comme résolu.`;
        render();
        openIncident(updatedIncident.id);
    });

    document.getElementById("open-add-incident").addEventListener("click", () => {
        addError.textContent = "";
        addForm.reset();
        document.getElementById("new-date").value = formatLocalDateInput(new Date());
        updateResolvedFields();
        addDialog.showModal();
        document.getElementById("new-date").focus();
    });
    document.querySelector("#add-incident-dialog .journal-close").addEventListener("click", () => addDialog.close());
    document.getElementById("cancel-add-incident").addEventListener("click", () => addDialog.close());
    addDialog.addEventListener("click", event => {
        if (event.target === addDialog) addDialog.close();
    });
    newStatus.addEventListener("change", updateResolvedFields);

    function updateResolvedFields() {
        const isResolved = newStatus.value === "Résolu";
        resolvedFields.hidden = !isResolved;
        document.getElementById("new-resolved-at").required = isResolved;
        document.getElementById("new-resolution-label").textContent = isResolved
            ? "Résumé de la solution appliquée"
            : "Résolution / suivi engagé";
    }

    addForm.addEventListener("submit", event => {
        event.preventDefault();
        addError.textContent = "";
        if (!addForm.reportValidity()) return;

        const situationDate = new Date(document.getElementById("new-date").value);
        const isResolved = newStatus.value === "Résolu";
        const resolutionDateValue = document.getElementById("new-resolved-at").value;
        const resolvedAt = isResolved ? new Date(resolutionDateValue) : null;
        if (Number.isNaN(situationDate.getTime()) || (isResolved && (!resolvedAt || Number.isNaN(resolvedAt.getTime())))) {
            addError.textContent = "Veuillez saisir des dates et heures valides.";
            return;
        }

        const incident = {
            id: createIncidentId(),
            dateLabel: formatDateLabel(situationDate),
            sortDate: situationDate.toISOString(),
            equipment: document.getElementById("new-equipment").value.trim(),
            estimate: document.getElementById("new-estimate").value.trim() || "Non renseignée",
            nature: document.getElementById("new-nature").value.trim(),
            description: document.getElementById("new-description").value.trim(),
            severity: document.getElementById("new-severity").value,
            status: newStatus.value,
            resolution: document.getElementById("new-resolution").value.trim()
        };
        if (!incident.equipment || !incident.nature || !incident.description || !incident.resolution) {
            addError.textContent = "Veuillez renseigner tous les champs obligatoires.";
            return;
        }
        if (isResolved) {
            incident.resolvedAt = resolvedAt.toISOString();
            incident.equipmentOperational = document.getElementById("new-equipment-operational").checked;
        }

        if (!saveIncidents([...incidents, incident])) {
            addError.textContent = message.textContent;
            return;
        }
        addDialog.close();
        queryFilter.value = "";
        severityFilter.value = "";
        statusFilter.value = "";
        render();
        message.textContent = `La situation ${incident.id} a été ajoutée au journal.`;
        addForm.reset();
        updateResolvedFields();
    });

    loadIncidents();
    render();
})();
