import { localizeDigits, translateText } from './i18n.js?v=80';

function normalizeSearchTerm(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[۰-۹]/g, ch => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)))
    .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
}

function personIcon(className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  const head = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  head.setAttribute('cx', '12');
  head.setAttribute('cy', '8.2');
  head.setAttribute('r', '3.3');
  const body = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  body.setAttribute('d', 'M5.5 19.5c.8-3.4 3.4-5.2 6.5-5.2s5.7 1.8 6.5 5.2');
  svg.append(head, body);
  return svg;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 1.35;
const ZOOM_STEP = 0.12;

export function createBuilder({ state, byId, node }) {
  let undoStack = [];
  let zoom = 1;
  let autoFit = true;
  let expanded = false;
  let linkMode = false;
  let ownerQuery = '';
  let prereqQuery = '';
  let hoveredConnection = null;

  function stageOwners(stage) {
    if (Array.isArray(stage.owners)) return stage.owners;
    return stage.owner ? [String(stage.owner)] : [];
  }

  function snapshotStages() {
    return state.stages.map(stage => ({
      id: stage.id,
      savedId: stage.savedId ?? null,
      name: stage.name,
      owners: [...stageOwners(stage)],
      requires: [...stage.requires],
    }));
  }

  function updateUndoButton() {
    const button = byId('undo-workflow');
    if (button) button.disabled = !undoStack.length;
  }

  function pushUndo() {
    undoStack.push({
      stages: snapshotStages(),
      selectedStage: state.selectedStage,
    });
    if (undoStack.length > 35) undoStack.shift();
    updateUndoButton();
  }

  function clearHistory() {
    undoStack = [];
    linkMode = false;
    hoveredConnection = null;
    ownerQuery = '';
    prereqQuery = '';
    updateUndoButton();
    updateLinkControls();
  }

  function restoreUndo() {
    if (!undoStack.length) return;
    const previous = undoStack.pop();
    state.stages = previous.stages.map(stage => ({
      id: stage.id,
      savedId: stage.savedId,
      name: stage.name,
      owners: [...stage.owners],
      requires: new Set(stage.requires),
    }));
    state.selectedStage = previous.selectedStage;
    linkMode = false;
    hoveredConnection = null;
    updateUndoButton();
    updateLinkControls();
    renderMap();
    renderEditor();
  }

  function clampZoom(value) {
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
  }

  function applyZoom() {
    const map = byId('stage-map');
    const frame = byId('map-stage-frame');
    const scroll = byId('map-scroll');
    const pct = byId('map-zoom-reset');
    const fitButton = byId('map-zoom-fit');
    if (!map || !frame) return;

    const width = map.offsetWidth;
    const height = map.offsetHeight;
    const isRtl = document.documentElement.dir === 'rtl';

    map.style.transformOrigin = isRtl ? 'top right' : 'top left';
    map.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
    if (zoom === 1 || !width || !height) {
      frame.style.width = '';
      frame.style.height = '';
    } else {
      frame.style.width = `${Math.max(scroll?.clientWidth || 0, Math.ceil(width * zoom))}px`;
      frame.style.height = `${Math.ceil(height * zoom)}px`;
    }

    if (pct) pct.textContent = localizeDigits(`${Math.round(zoom * 100)}%`);
    if (fitButton) fitButton.setAttribute('aria-pressed', String(autoFit));
    const zoomOut = byId('map-zoom-out');
    const zoomIn = byId('map-zoom-in');
    if (zoomOut) zoomOut.disabled = zoom <= ZOOM_MIN;
    if (zoomIn) zoomIn.disabled = zoom >= ZOOM_MAX;
    requestAnimationFrame(drawConnections);
  }

  function fitZoom() {
    const scroll = byId('map-scroll');
    const map = byId('stage-map');
    if (!scroll || !map) return;
    autoFit = true;
    const prevTransform = map.style.transform;
    map.style.transform = '';
    const contentWidth = map.scrollWidth;
    const contentHeight = map.scrollHeight;
    map.style.transform = prevTransform;

    if (!scroll.clientWidth || !scroll.clientHeight || !contentWidth || !contentHeight) {
      zoom = 1;
    } else {
      const ratioX = (scroll.clientWidth - 16) / contentWidth;
      const ratioY = (scroll.clientHeight - 16) / contentHeight;
      zoom = clampZoom(Math.min(1, ratioX, ratioY));
    }
    applyZoom();
  }

  function setZoom(nextZoom, isAuto = false) {
    autoFit = isAuto;
    zoom = clampZoom(nextZoom);
    applyZoom();
  }

  function toggleExpanded() {
    expanded = !expanded;
    const workspace = byId('workflow-form');
    const toggle = byId('map-expand-toggle');
    if (workspace) workspace.classList.toggle('is-expanded', expanded);
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(expanded));
      toggle.textContent = translateText(expanded ? 'Collapse' : 'Expand');
    }
    requestAnimationFrame(() => {
      if (autoFit) fitZoom();
      else applyZoom();
    });
  }

  function collectGraphSets(selectedId) {
    const upstream = new Set();
    const downstream = new Set();
    const byKey = new Map(state.stages.map(stage => [stage.id, stage]));
    const dependents = new Map(state.stages.map(stage => [stage.id, []]));
    for (const stage of state.stages) {
      for (const reqId of stage.requires) dependents.get(reqId)?.push(stage.id);
    }

    const upQueue = [...(byKey.get(selectedId)?.requires || [])];
    while (upQueue.length) {
      const id = upQueue.shift();
      if (upstream.has(id)) continue;
      upstream.add(id);
      for (const reqId of byKey.get(id)?.requires || []) upQueue.push(reqId);
    }

    const downQueue = [...(dependents.get(selectedId) || [])];
    while (downQueue.length) {
      const id = downQueue.shift();
      if (downstream.has(id)) continue;
      downstream.add(id);
      for (const depId of dependents.get(id) || []) downQueue.push(depId);
    }
    return { upstream, downstream };
  }

  function computeDepths() {
    const depths = new Map();
    const byKey = new Map(state.stages.map(stage => [stage.id, stage]));
    function depthOf(id, seen = new Set()) {
      if (depths.has(id)) return depths.get(id);
      if (seen.has(id)) return 0;
      seen.add(id);
      const stage = byKey.get(id);
      const nextDepth = !stage || !stage.requires.size
        ? 0
        : Math.max(...[...stage.requires].map(reqId => depthOf(reqId, new Set(seen)))) + 1;
      depths.set(id, nextDepth);
      return nextDepth;
    }
    for (const stage of state.stages) depthOf(stage.id);
    return depths;
  }

  function canRequire(stageId, targetId) {
    if (stageId === targetId) return false;
    return !collectGraphSets(stageId).downstream.has(targetId);
  }

  function updateLinkControls() {
    const selected = state.stages.find(item => item.id === state.selectedStage);
    const hasLinkables = selected && state.stages.length > 1;
    if (!hasLinkables) linkMode = false;

    const toggle = byId('map-link-toggle');
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(linkMode));
      toggle.disabled = !hasLinkables;
    }
    const inspectorLink = byId('inspector-link-toggle');
    if (inspectorLink) {
      inspectorLink.setAttribute('aria-pressed', String(linkMode));
      inspectorLink.disabled = !hasLinkables;
      inspectorLink.textContent = translateText(linkMode ? 'Done linking' : 'Link on map');
    }

    const banner = byId('map-link-banner');
    if (banner) {
      banner.hidden = !linkMode || !selected;
      if (linkMode && selected) {
        const label = selected.name.trim() || `Stage ${state.stages.indexOf(selected) + 1}`;
        banner.textContent = translateText(`Link mode: click an earlier stage to connect or disconnect it before "${label}".`);
      }
    }

    const hint = byId('map-hint');
    if (hint) {
      const marker = node('span', '↳ ');
      marker.setAttribute('aria-hidden', 'true');
      const text = linkMode && selected
        ? 'Click highlighted stages to add or remove prerequisites. Press Link steps again to exit.'
        : 'Parallel stages appear in the same wave column. Click a link line to remove it.';
      hint.replaceChildren(marker, document.createTextNode(translateText(text)));
    }
  }

  function toggleLink(stage, targetId) {
    if (!canRequire(stage.id, targetId)) return;
    pushUndo();
    if (stage.requires.has(targetId)) stage.requires.delete(targetId);
    else stage.requires.add(targetId);
    renderMap();
    renderEditor();
  }

  function renderMap() {
    const map = byId('stage-map');
    const depths = computeDepths();
    const columns = [];
    for (const stage of state.stages) {
      const col = depths.get(stage.id) || 0;
      (columns[col] ??= []).push(stage);
    }

    const waveCount = columns.filter(Boolean).length;
    const summaryPill = byId('workflow-stage-summary');
    if (summaryPill) {
      const stageWord = state.stages.length === 1 ? 'stage' : 'stages';
      const waveWord = waveCount === 1 ? 'wave' : 'waves';
      summaryPill.textContent = translateText(`${state.stages.length} ${stageWord} · ${waveCount || 1} ${waveWord}`);
    }
    const mapCount = byId('map-count');
    if (mapCount) {
      mapCount.textContent = translateText(`${state.stages.length} ${state.stages.length === 1 ? 'stage' : 'stages'}`);
    }

    const selected = state.stages.find(item => item.id === state.selectedStage);
    const { upstream, downstream } = collectGraphSets(state.selectedStage);
    const stageIndices = new Map(state.stages.map((item, idx) => [item.id, idx]));

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'map-connections';
    const defs = document.createElementNS(SVG_NS, 'defs');
    const marker = document.createElementNS(SVG_NS, 'marker');
    marker.id = 'map-arrow';
    marker.setAttribute('viewBox', '0 0 10 10');
    marker.setAttribute('refX', '8');
    marker.setAttribute('refY', '5');
    marker.setAttribute('markerWidth', '7');
    marker.setAttribute('markerHeight', '7');
    marker.setAttribute('orient', 'auto-start-reverse');
    const arrow = document.createElementNS(SVG_NS, 'path');
    arrow.setAttribute('d', 'M 0 1.5 L 9 5 L 0 8.5 z');
    marker.append(arrow);
    defs.append(marker);
    svg.append(defs);

    const lanes = columns.map((stagesInWave, waveIndex) => {
      const lane = node('div', undefined, 'map-lane');
      const laneHead = node('div', undefined, 'lane-head');
      laneHead.append(
        node('span', translateText(`Wave ${waveIndex + 1}`), 'lane-title'),
        node('span', localizeDigits(String(stagesInWave.length)), 'lane-count'),
      );
      lane.append(laneHead);

      for (const stage of stagesInWave) {
        const idx = stageIndices.get(stage.id);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'map-step';
        card.dataset.stageId = String(stage.id);
        card.setAttribute('aria-pressed', String(stage.id === state.selectedStage));

        if (upstream.has(stage.id)) card.classList.add('is-upstream');
        if (downstream.has(stage.id)) card.classList.add('is-downstream');

        const isLinkingCandidate = linkMode && selected && stage.id !== selected.id;
        const alreadyLinked = Boolean(selected?.requires.has(stage.id));
        const blocked = isLinkingCandidate && !canRequire(selected.id, stage.id);

        if (linkMode && selected && stage.id === selected.id) card.classList.add('is-link-target');
        if (isLinkingCandidate && alreadyLinked) card.classList.add('is-link-active');
        else if (isLinkingCandidate && !blocked) card.classList.add('is-link-candidate');
        else if (blocked) card.classList.add('is-link-blocked');

        const top = node('div', undefined, 'step-top');
        top.append(node('span', localizeDigits(String(idx + 1).padStart(2, '0')), 'step-index'));

        if (isLinkingCandidate) {
          const badge = node('span', translateText(alreadyLinked ? 'Linked' : blocked ? 'Cycle' : '+ Link'), 'step-link-badge');
          top.append(badge);
        } else if (stage.requires.size) {
          top.append(node('span', translateText(`After ${stage.requires.size} ${stage.requires.size === 1 ? 'stage' : 'stages'}`), 'step-req-badge'));
        } else {
          top.append(node('span', translateText('Start'), 'step-start-badge'));
        }

        const title = node('strong', stage.name.trim() || translateText(`Stage ${idx + 1}`), 'step-title');

        const assignedIds = stageOwners(stage);
        const assignedUsers = assignedIds
          .map(id => state.users.find(user => String(user.id) === String(id)))
          .filter(Boolean);

        const ownersRow = node('div', undefined, 'step-owners');
        if (assignedUsers.length) {
          const label = assignedUsers.length === 1
            ? assignedUsers[0].username
            : `${assignedUsers[0].username} +${localizeDigits(String(assignedUsers.length - 1))}`;
          ownersRow.append(personIcon('step-owner-icon'), node('span', label, 'step-owner'));
        } else {
          ownersRow.append(node('span', translateText('No approver'), 'step-owner unassigned'));
        }

        card.append(top, title, ownersRow);
        card.addEventListener('click', () => {
          if (linkMode && selected && stage.id !== selected.id) {
            if (!blocked) toggleLink(selected, stage.id);
            return;
          }
          selectStage(stage.id);
        });
        lane.append(card);
      }
      return lane;
    });

    const ghostLane = node('div', undefined, 'map-lane map-lane-add');
    const ghostAdd = node('button', undefined, 'map-add-card');
    ghostAdd.type = 'button';
    ghostAdd.append(node('span', '+', 'map-add-plus'), node('span', translateText('Add stage'), 'map-add-label'));
    ghostAdd.addEventListener('click', () => addStage(true));
    ghostLane.append(ghostAdd);

    map.replaceChildren(svg, ...lanes, ghostLane);
    updateLinkControls();

    if (autoFit) requestAnimationFrame(fitZoom);
    else requestAnimationFrame(applyZoom);
  }

  function drawConnections() {
    const map = byId('stage-map');
    const svg = byId('map-connections');
    if (!map || !svg || !map.offsetParent) return;

    const defs = svg.querySelector('defs');
    svg.replaceChildren(...(defs ? [defs] : []));
    const mapRect = map.getBoundingClientRect();
    const scale = zoom || 1;
    const width = Math.max(1, map.scrollWidth);
    const height = Math.max(1, map.scrollHeight);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const nodes = new Map([...map.querySelectorAll('.map-step')].map(el => [Number(el.dataset.stageId), el]));
    const stageById = new Map(state.stages.map(stage => [stage.id, stage]));

    for (const stage of state.stages) {
      const toNode = nodes.get(stage.id);
      if (!toNode) continue;
      const toRect = toNode.getBoundingClientRect();

      for (const reqId of stage.requires) {
        const fromNode = nodes.get(reqId);
        if (!fromNode) continue;
        const fromRect = fromNode.getBoundingClientRect();

        const isRightToLeft = (fromRect.left + fromRect.width / 2) > (toRect.left + toRect.width / 2);
        const startX = ((isRightToLeft ? fromRect.left : fromRect.right) - mapRect.left) / scale;
        const endX = ((isRightToLeft ? toRect.right : toRect.left) - mapRect.left) / scale;
        const startY = (fromRect.top + fromRect.height / 2 - mapRect.top) / scale;
        const endY = (toRect.top + toRect.height / 2 - mapRect.top) / scale;

        const curve = Math.max(26, Math.abs(endX - startX) * 0.45);
        const cp1x = isRightToLeft ? startX - curve : startX + curve;
        const cp2x = isRightToLeft ? endX + curve : endX - curve;
        const d = `M ${startX} ${startY} C ${cp1x} ${startY}, ${cp2x} ${endY}, ${endX} ${endY}`;

        const group = document.createElementNS(SVG_NS, 'g');
        const hit = document.createElementNS(SVG_NS, 'path');
        hit.setAttribute('d', d);
        hit.classList.add('connection-hit');

        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        path.dataset.connection = `${reqId}-${stage.id}`;
        path.setAttribute('marker-end', 'url(#map-arrow)');
        if (stage.id === state.selectedStage || reqId === state.selectedStage) path.classList.add('selected');

        const fromName = stageById.get(reqId)?.name.trim() || translateText(`Stage ${state.stages.findIndex(s => s.id === reqId) + 1}`);
        const toName = stage.name.trim() || translateText(`Stage ${state.stages.findIndex(s => s.id === stage.id) + 1}`);
        const title = document.createElementNS(SVG_NS, 'title');
        title.textContent = translateText(`Click to remove link: ${fromName} → ${toName}`);
        group.append(title, hit, path);

        hit.addEventListener('click', event => {
          event.stopPropagation();
          pushUndo();
          stage.requires.delete(reqId);
          renderMap();
          renderEditor();
        });
        svg.append(group);
      }
    }
  }

  function renderOwnerPicker(stage) {
    const selectedIds = stageOwners(stage);
    const selectedSet = new Set(selectedIds);
    const fieldset = node('fieldset', undefined, 'owner-picker');
    const header = node('div', undefined, 'owner-picker-header');
    header.append(node('legend', translateText('Stage approvers')));

    const meta = node('div', undefined, 'owner-picker-meta');
    const countPill = node('span', translateText(`${selectedIds.length} selected`), selectedIds.length ? 'owner-count-pill has-selection' : 'owner-count-pill');
    meta.append(countPill);

    const clearBtn = node('button', translateText('Clear selection'), 'owner-clear');
    clearBtn.type = 'button';
    clearBtn.hidden = !selectedIds.length;
    clearBtn.addEventListener('click', () => {
      pushUndo();
      stage.owners = [];
      renderOwnerSection();
      renderMap();
    });
    meta.append(clearBtn);
    header.append(meta);

    const chips = node('div', undefined, 'owner-chips');
    const list = node('div', undefined, 'owner-list owner-grid');
    const search = node('input', undefined, 'owner-search');
    search.id = 'stage-owner';
    search.type = 'search';
    search.placeholder = translateText('Search people…');
    search.setAttribute('aria-label', translateText('Search people…'));
    search.value = ownerQuery;

    function syncSelectedChips() {
      const current = stageOwners(stage);
      selectedSet.clear();
      for (const id of current) selectedSet.add(id);
      countPill.textContent = translateText(`${current.length} selected`);
      countPill.className = current.length ? 'owner-count-pill has-selection' : 'owner-count-pill';
      clearBtn.hidden = !current.length;

      chips.replaceChildren();
      if (!current.length) {
        chips.hidden = false;
        chips.append(node('span', translateText('Pick at least one person who can approve this stage.'), 'muted owner-empty-hint'));
        return;
      }
      if (!ownerQuery.trim()) {
        chips.hidden = true;
        return;
      }
      chips.hidden = false;
      for (const id of current) {
        const user = state.users.find(item => String(item.id) === String(id));
        if (!user) continue;
        const chip = node('span', undefined, 'owner-chip');
        chip.append(personIcon('owner-chip-icon'), node('span', user.username, 'owner-chip-name'));
        const remove = node('button', '×', 'owner-chip-remove');
        remove.type = 'button';
        remove.setAttribute('aria-label', translateText(`Remove ${user.username}`));
        remove.addEventListener('click', () => {
          pushUndo();
          stage.owners = stageOwners(stage).filter(item => item !== String(user.id));
          renderOwnerSection();
          renderMap();
        });
        chip.append(remove);
        chips.append(chip);
      }
    }

    function renderOwnerList() {
      const term = normalizeSearchTerm(ownerQuery);
      const filtered = state.users.filter(user => !term || normalizeSearchTerm(user.username).includes(term));
      list.replaceChildren();
      if (!filtered.length) {
        list.append(node('p', translateText('No matching people.'), 'muted owner-no-match'));
        return;
      }
      for (const user of filtered) {
        const idStr = String(user.id);
        const option = node('label', undefined, 'owner-option owner-card');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.value = idStr;
        box.checked = selectedSet.has(idStr);
        box.addEventListener('change', () => {
          pushUndo();
          const current = stageOwners(stage);
          if (box.checked && !current.includes(idStr)) stage.owners = [...current, idStr];
          else if (!box.checked) stage.owners = current.filter(item => item !== idStr);
          syncSelectedChips();
          renderMap();
        });
        const nameEl = node('span', user.username, 'owner-name');
        nameEl.dir = 'auto';
        option.append(
          box,
          personIcon('owner-card-icon'),
          nameEl,
          node('span', '✓', 'owner-check-badge'),
        );
        list.append(option);
      }
    }

    function renderOwnerSection() {
      syncSelectedChips();
      renderOwnerList();
    }

    search.addEventListener('input', () => {
      ownerQuery = search.value;
      syncSelectedChips();
      renderOwnerList();
    });

    fieldset.append(header, chips, search, list);
    renderOwnerSection();
    return fieldset;
  }

  function renderPrerequisitePicker(stage) {
    const depths = computeDepths();
    const candidates = state.stages
      .map((item, idx) => ({ item, idx, depth: depths.get(item.id) || 0 }))
      .filter(({ item }) => canRequire(stage.id, item.id));

    const fieldset = node('fieldset', undefined, 'prerequisites');
    const header = node('div', undefined, 'prereq-header');
    header.append(node('legend', translateText('Starts after')));

    const meta = node('div', undefined, 'owner-picker-meta');
    const reqCount = stage.requires.size;
    const statusPill = node(
      'span',
      translateText(reqCount ? `After ${reqCount} ${reqCount === 1 ? 'stage' : 'stages'}` : 'Starts immediately'),
      reqCount ? 'owner-count-pill has-selection' : 'owner-count-pill',
    );
    meta.append(statusPill);

    const clearBtn = node('button', translateText('Clear selection'), 'owner-clear');
    clearBtn.type = 'button';
    clearBtn.hidden = !reqCount;
    clearBtn.addEventListener('click', () => {
      pushUndo();
      stage.requires.clear();
      renderMap();
      renderEditor();
    });

    const linkBtn = node('button', translateText(linkMode ? 'Done linking' : 'Link on map'), 'stage-quick-btn quiet');
    linkBtn.id = 'inspector-link-toggle';
    linkBtn.type = 'button';
    linkBtn.setAttribute('aria-pressed', String(linkMode));
    linkBtn.disabled = state.stages.length < 2;
    linkBtn.addEventListener('click', () => {
      linkMode = !linkMode;
      renderMap();
    });

    meta.append(clearBtn, linkBtn);
    header.append(meta);
    fieldset.append(header);

    const chips = node('div', undefined, 'prereq-chips');
    const list = node('div', undefined, 'prereq-list');

    function syncPrereqChips() {
      const activeCount = stage.requires.size;
      statusPill.textContent = translateText(activeCount ? `After ${activeCount} ${activeCount === 1 ? 'stage' : 'stages'}` : 'Starts immediately');
      statusPill.className = activeCount ? 'owner-count-pill has-selection' : 'owner-count-pill';
      clearBtn.hidden = !activeCount;

      chips.replaceChildren();
      if (!activeCount) {
        chips.append(node('span', translateText(candidates.length ? 'Starts immediately after batch creation.' : 'Add another stage to set order.'), 'muted owner-empty-hint'));
        return;
      }
      for (const { item, idx } of candidates) {
        if (!stage.requires.has(item.id)) continue;
        const label = item.name.trim() || translateText(`Stage ${idx + 1}`);
        const chip = node('span', undefined, 'owner-chip');
        chip.append(node('span', localizeDigits(String(idx + 1)), 'prereq-chip-index'), node('span', label, 'owner-chip-name'));
        const remove = node('button', '×', 'owner-chip-remove');
        remove.type = 'button';
        remove.setAttribute('aria-label', translateText(`Remove ${label}`));
        remove.addEventListener('click', () => {
          pushUndo();
          stage.requires.delete(item.id);
          renderMap();
          renderEditor();
        });
        chip.append(remove);
        chips.append(chip);
      }
    }

    function renderPrereqList() {
      const term = prereqQuery.trim().toLowerCase();
      const filtered = candidates.filter(({ item, idx }) => {
        const label = (item.name.trim() || `Stage ${idx + 1}`).toLowerCase();
        return !term || label.includes(term) || String(idx + 1).includes(term);
      });
      list.replaceChildren();
      if (!candidates.length) {
        list.append(node('p', translateText('No earlier stages available yet.'), 'muted owner-no-match'));
        return;
      }
      if (!filtered.length) {
        list.append(node('p', translateText('No matching stages.'), 'muted owner-no-match'));
        return;
      }
      for (const { item, idx, depth } of filtered) {
        const option = node('label', undefined, 'owner-option');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = stage.requires.has(item.id);
        box.addEventListener('change', () => {
          pushUndo();
          if (box.checked) stage.requires.add(item.id);
          else stage.requires.delete(item.id);
          renderMap();
          renderEditor();
        });
        const info = node('span', undefined, 'owner-identity');
        info.append(
          node('span', item.name.trim() || translateText(`Stage ${idx + 1}`), 'owner-name'),
          node('span', translateText(`Wave ${depth + 1}`), 'prereq-sub'),
        );
        option.append(
          box,
          node('span', localizeDigits(String(idx + 1).padStart(2, '0')), 'prereq-step-badge'),
          info,
          node('span', '✓', 'owner-check-badge'),
        );
        list.append(option);
      }
    }

    fieldset.append(chips);
    if (candidates.length > 5) {
      const search = node('input', undefined, 'owner-search');
      search.type = 'search';
      search.placeholder = translateText('Search stages…');
      search.value = prereqQuery;
      search.addEventListener('input', () => {
        prereqQuery = search.value;
        renderPrereqList();
      });
      fieldset.append(search);
    }
    fieldset.append(list);
    syncPrereqChips();
    renderPrereqList();
    return fieldset;
  }

  function addNextStageAfter(sourceStage) {
    pushUndo();
    const sourceIndex = state.stages.findIndex(item => item.id === sourceStage.id);
    const id = ++state.nextStage;
    const next = {
      id,
      name: '',
      owners: [],
      requires: new Set([sourceStage.id]),
    };
    state.stages.splice(sourceIndex + 1, 0, next);
    state.selectedStage = id;
    linkMode = false;
    ownerQuery = '';
    prereqQuery = '';
    renderMap();
    renderEditor();
    byId('stage-name')?.focus();
  }

  function duplicateStage(sourceStage) {
    pushUndo();
    const sourceIndex = state.stages.findIndex(item => item.id === sourceStage.id);
    const id = ++state.nextStage;
    const baseName = sourceStage.name.trim();
    const copy = {
      id,
      name: baseName ? `${baseName} (${translateText('Copy')})` : '',
      owners: [...stageOwners(sourceStage)],
      requires: new Set(sourceStage.requires),
    };
    state.stages.splice(sourceIndex + 1, 0, copy);
    state.selectedStage = id;
    linkMode = false;
    renderMap();
    renderEditor();
    byId('stage-name')?.focus();
  }

  function moveStage(index, delta) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= state.stages.length) return;
    pushUndo();
    const [moved] = state.stages.splice(index, 1);
    state.stages.splice(nextIndex, 0, moved);
    renderMap();
    renderEditor();
  }

  function renderEditor() {
    const editor = byId('stage-editor');
    const badge = byId('wf-inspector-badge');
    const index = state.stages.findIndex(stage => stage.id === state.selectedStage);
    const stage = state.stages[index];

    if (!stage) {
      if (badge) badge.textContent = '';
      editor.replaceChildren(node('p', translateText('Add your first stage to get started.'), 'muted wf-empty-inspector'));
      return;
    }

    if (badge) badge.textContent = translateText(`${index + 1} of ${state.stages.length} stages`);

    const head = node('div', undefined, 'wf-stage-actions');
    const nextBtn = node('button', translateText('+ Next step'), 'stage-quick-btn quiet');
    nextBtn.type = 'button';
    nextBtn.title = translateText('Add a stage that starts right after this one');
    nextBtn.addEventListener('click', () => addNextStageAfter(stage));

    const dupBtn = node('button', translateText('Duplicate'), 'stage-quick-btn quiet');
    dupBtn.type = 'button';
    dupBtn.title = translateText('Duplicate this stage');
    dupBtn.addEventListener('click', () => duplicateStage(stage));

    const moveUp = node('button', '↑', 'stage-quick-btn quiet wf-order-btn');
    moveUp.type = 'button';
    moveUp.disabled = index === 0;
    moveUp.title = translateText('Move earlier');
    moveUp.setAttribute('aria-label', translateText('Move earlier'));
    moveUp.addEventListener('click', () => moveStage(index, -1));

    const moveDown = node('button', '↓', 'stage-quick-btn quiet wf-order-btn');
    moveDown.type = 'button';
    moveDown.disabled = index === state.stages.length - 1;
    moveDown.title = translateText('Move later');
    moveDown.setAttribute('aria-label', translateText('Move later'));
    moveDown.addEventListener('click', () => moveStage(index, 1));

    const removeBtn = node('button', translateText('Remove stage'), 'stage-quick-btn remove-stage');
    removeBtn.type = 'button';
    removeBtn.disabled = state.stages.length <= 1;
    removeBtn.addEventListener('click', () => {
      if (state.stages.length <= 1) return;
      pushUndo();
      for (const other of state.stages) other.requires.delete(stage.id);
      state.stages = state.stages.filter(item => item.id !== stage.id);
      state.selectedStage = state.stages[Math.min(index, state.stages.length - 1)]?.id ?? null;
      linkMode = false;
      renderMap();
      renderEditor();
    });

    head.append(nextBtn, dupBtn, moveUp, moveDown, removeBtn);

    const nameField = node('label', translateText('Stage name'), 'wf-stage-name-field');
    const nameInput = document.createElement('input');
    nameInput.id = 'stage-name';
    nameInput.maxLength = 120;
    nameInput.placeholder = translateText('e.g. Pressure & leak check');
    nameInput.value = stage.name;
    let nameUndoSnapshotTaken = false;
    nameInput.addEventListener('focus', () => {
      nameUndoSnapshotTaken = false;
    });
    nameInput.addEventListener('input', () => {
      if (!nameUndoSnapshotTaken) {
        pushUndo();
        nameUndoSnapshotTaken = true;
      }
      stage.name = nameInput.value;
      const stepEl = byId('stage-map')?.querySelector(`[data-stage-id="${stage.id}"] .step-title`);
      if (stepEl) stepEl.textContent = stage.name.trim() || translateText(`Stage ${index + 1}`);
      requestAnimationFrame(drawConnections);
    });
    nameField.append(nameInput);

    editor.replaceChildren(head, nameField, renderOwnerPicker(stage), renderPrerequisitePicker(stage));
  }

  function selectStage(id) {
    state.selectedStage = id;
    ownerQuery = '';
    prereqQuery = '';
    renderMap();
    renderEditor();
  }

  function addStage(focus = false) {
    if (state.stages.length) pushUndo();
    const id = ++state.nextStage;
    const prev = state.stages[state.stages.length - 1];
    const requires = prev ? new Set([prev.id]) : new Set();
    state.stages.push({ id, name: '', owners: [], requires });
    linkMode = false;
    selectStage(id);
    if (focus) byId('stage-name')?.focus();
  }

  byId('undo-workflow')?.addEventListener('click', restoreUndo);
  byId('map-link-toggle')?.addEventListener('click', () => {
    linkMode = !linkMode;
    renderMap();
  });
  byId('map-zoom-out')?.addEventListener('click', () => setZoom(zoom - ZOOM_STEP));
  byId('map-zoom-in')?.addEventListener('click', () => setZoom(zoom + ZOOM_STEP));
  byId('map-zoom-reset')?.addEventListener('click', () => setZoom(1));
  byId('map-zoom-fit')?.addEventListener('click', fitZoom);
  byId('map-expand-toggle')?.addEventListener('click', toggleExpanded);

  return { addStage, selectStage, renderEditor, renderMap, drawConnections, clearHistory, fitZoom };
}
