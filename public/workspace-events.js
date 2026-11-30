/* G0DC0D3 Workspace Interactions, Project Popover & Local/HF Stack Controller (split from app.js) */
'use strict';

function closeAllTaskRowMenus() {
  $$('.task-row-menu:not(.hidden)').forEach(m => {
    m.classList.add('hidden');
    m.style.top = '';
    m.style.left = '';
  });
  $$('.task-item-row.menu-open').forEach(r => r.classList.remove('menu-open'));
  $$('[data-task-menu-trigger][aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
}

function openTaskRowMenu(row, anchorPoint = null) {
  if (!row) return;
  const menu = row.querySelector('.task-row-menu');
  const trigger = row.querySelector('[data-task-menu-trigger]');
  if (!menu) return;
  const wasOpen = !menu.classList.contains('hidden');
  closeAllTaskRowMenus();
  if (wasOpen && !anchorPoint) return;
  menu.classList.remove('hidden');
  row.classList.add('menu-open');
  trigger?.setAttribute('aria-expanded', 'true');
  const rect = (trigger && trigger.getBoundingClientRect().width > 0 ? trigger : row).getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const menuW = Math.max(152, Math.ceil(menuRect.width || 156));
  const menuH = Math.max(84, Math.ceil(menuRect.height || 112));
  const margin = 10;
  let left = anchorPoint ? anchorPoint.x : (rect.right - menuW);
  let top = anchorPoint ? anchorPoint.y : (rect.bottom + 4);
  if (top + menuH > window.innerHeight - margin) {
    top = anchorPoint ? Math.max(margin, anchorPoint.y - menuH - 4) : Math.max(margin, rect.top - menuH - 4);
  }
  if (left + menuW > window.innerWidth - margin) left = window.innerWidth - menuW - margin;
  if (left < margin) left = margin;
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  menu.querySelector('.task-row-menu-item')?.focus({ preventScroll: true });
}

document.addEventListener('click', (event) => {
  if (!event.target.closest('.task-row-menu') && !event.target.closest('[data-task-menu-trigger]')) {
    closeAllTaskRowMenus();
  }
}, true);

document.addEventListener('click', (event) => {
  $$('.task-more[open]').forEach(menu=>{if(!menu.contains(event.target)||event.target.closest('button,a'))menu.open=false;});
  const command = event.target.closest('[data-command-index]');
  if (command) { event.stopPropagation(); event.stopImmediatePropagation(); runCommand(Number(command.dataset.commandIndex)); return; }
  const fileButton = event.target.closest('[data-open-file]');
  if (fileButton) { fileJumpTarget = null; fileSelections.set(selectedId,fileButton.dataset.openFile); renderFileTree(); renderFilePreview(); $$('.file-tree-item').find(item => item.dataset.openFile === fileSelections.get(selectedId))?.focus({preventScroll:true}); return; }
  const pageButton = event.target.closest('[data-file-page]');
  if (pageButton) {
    fileJumpTarget = null;
    const pane = pageButton.dataset.pane || '';
    const path = pane === 'pane-right' ? splitPaneFile : fileSelections.get(selectedId);
    const key = pane ? `${selectedId}:${path}:${pane}` : `${selectedId}:${path}`;
    filePages.set(key, (filePages.get(key) || 0) + Number(pageButton.dataset.filePage));
    renderFilePreview();
    (pane ? $(`#${pane} .file-code`) : $('.file-code'))?.focus();
    return;
  }
  const copyFileBtn = event.target.closest('[data-copy-file]');
  if (copyFileBtn) {
    const targetPath = copyFileBtn.closest('#pane-right') ? splitPaneFile : fileSelections.get(selectedId);
    const file = selectedData?.files?.find(file => file.path === targetPath);
    if (file) navigator.clipboard.writeText(typeof file.content === 'string' ? file.content : pretty(file.content)).then(() => toast('File copied.')).catch(() => toast('Clipboard unavailable. Select the file contents to copy.'));
    return;
  }
  const crewButton = event.target.closest('[data-crew-action]');
  if (crewButton) { crewAction(crewButton.dataset.crewAction); return; }
  if (event.target.closest('[data-crew-review]')) { openCrewReview(); return; }
  const removeMention = event.target.closest('[data-remove-mention]');
  if (removeMention) { removeDraftMention(removeMention.dataset.removeMention); return; }
  const addCheck = event.target.closest('[data-add-check]');
  if (addCheck) {
    const command = addCheck.dataset.addCheck;
    const checksInput = $('#create-checks');
    const execToggle = $('#create-execution');
    if (command && checksInput) {
      const existing = checksInput.value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!existing.includes(command)) {
        checksInput.value = [...existing, command].join('\n');
        toast(`Added check: ${command}`);
      } else {
        toast(`Check already added: ${command}`);
      }
      addCheck.classList.add('is-added');
      const plus = $('.check-chip-plus', addCheck);
      if (plus) plus.textContent = '✓';
    }
    if (execToggle && !execToggle.disabled && !execToggle.checked) {
      execToggle.checked = true;
      execToggle.dispatchEvent(new Event('change'));
    }
    return;
  }
  const approvalBtn = event.target.closest('[data-approval-decision]');
  if (approvalBtn && selectedData?.task) {
    resolveApprovalAction(selectedData.task, approvalBtn.dataset.approvalDecision);
    return;
  }
  const forkCp = event.target.closest('[data-fork-checkpoint]');
  if (forkCp && selectedData?.task) {
    forkTaskAction(selectedData.task, { fromHash: forkCp.dataset.forkCheckpoint });
    return;
  }
  const restoreCp = event.target.closest('[data-restore-checkpoint]');
  if (restoreCp && selectedData?.task) {
    const hash = restoreCp.dataset.restoreCheckpoint;
    confirmModal({
      title: 'Restore Git checkpoint?',
      message: `This runs git reset --hard and git clean -fd to ${hash.slice(0, 8)}, discarding later commits and uncommitted workspace edits.`,
      confirmLabel: 'Restore checkpoint',
      danger: true,
    }).then(ok => { if (ok && selectedData?.task) restoreCheckpointAction(selectedData.task, hash); });
    return;
  }
  const commitToggle = event.target.closest('[data-commit-toggle]');
  if (commitToggle && selectedData?.task) {
    commitFormOpen = !commitFormOpen;
    changesSignature = '';
    renderChanges(selectedData.diff || []);
    if (commitFormOpen) $('#changes-commit-message')?.focus();
    return;
  }
  if (event.target.closest('[data-commit-cancel]')) {
    commitFormOpen = false;
    changesSignature = '';
    if (selectedData) renderChanges(selectedData.diff || []);
    return;
  }
  if (event.target.closest('[data-open-privacy]')) {
    openSettings('privacy');
    return;
  }
  const renameCurrent = event.target.closest('[data-rename-current]');
  if (renameCurrent && selectedData?.task) {
    renameCurrent.closest('details')?.removeAttribute('open');
    startInlineRename(selectedData.task, $('#selected-title'));
    return;
  }
  const retitleRowBtn = event.target.closest('[data-retitle-task]');
  if (retitleRowBtn) {
    event.stopPropagation();
    const t = state.tasks.find(item => item.id === retitleRowBtn.dataset.retitleTask);
    if (t) retitleTaskAction(t);
    return;
  }
  const dismissRowMenus = () => closeAllTaskRowMenus();
  const autopilotRowBtn = event.target.closest('[data-autopilot-task]');
  if (autopilotRowBtn) {
    event.stopPropagation();
    dismissRowMenus();
    openAutopilotDialog(autopilotRowBtn.dataset.autopilotTask);
    return;
  }
  const stopAutopilotRowBtn = event.target.closest('[data-stop-autopilot-task]');
  if (stopAutopilotRowBtn) {
    event.stopPropagation();
    dismissRowMenus();
    stopAutopilotForTask(stopAutopilotRowBtn.dataset.stopAutopilotTask);
    return;
  }
  const renameRowBtn = event.target.closest('[data-rename-task]');
  if (renameRowBtn) {
    event.stopPropagation();
    dismissRowMenus();
    const t = state.tasks.find(item => item.id === renameRowBtn.dataset.renameTask);
    const nameEl = renameRowBtn.closest('.task-item-row')?.querySelector('.task-item-name');
    if (t && nameEl) startInlineRename(t, nameEl);
    return;
  }
  const pinRowBtn = event.target.closest('[data-pin-task]');
  if (pinRowBtn) {
    event.stopPropagation();
    dismissRowMenus();
    togglePinTask(pinRowBtn.dataset.pinTask);
    return;
  }
  const deleteRowBtn = event.target.closest('[data-delete-task]');
  if (deleteRowBtn) {
    event.stopPropagation();
    dismissRowMenus();
    const t = state.tasks.find(item => item.id === deleteRowBtn.dataset.deleteTask);
    if (t) purgeTaskAction(t);
    return;
  }
  const purgeBtn = event.target.closest('[data-purge-task]');
  if (purgeBtn && selectedData?.task) {
    purgeBtn.closest('details')?.removeAttribute('open');
    purgeTaskAction(selectedData.task);
    return;
  }
  const copyTranscript = event.target.closest('[data-copy-transcript]');
  if (copyTranscript && selectedData?.task) {
    copyTranscriptAction(selectedData.task, copyTranscript.classList.contains('copy-transcript-btn') ? copyTranscript : null);
    return;
  }
  const copyPr = event.target.closest('[data-copy-pr-summary]');
  if (copyPr && selectedData?.task) {
    const diff = selectedData.diff || [];
    const statsByPath = new Map(diff.map(item => [item.path, diffFileStats(item)]));
    const md = formatPrSummaryMarkdown(selectedData.task, diff, statsByPath);
    navigator.clipboard.writeText(md)
      .then(() => {
        copyPr.classList.add('copied');
        copyPr.textContent = 'Copied ✓';
        clearTimeout(copyCodeTimers.get(copyPr));
        copyCodeTimers.set(copyPr, setTimeout(() => {
          copyPr.classList.remove('copied');
          copyPr.textContent = 'Copy PR summary';
        }, 1800));
        toast('PR summary copied to clipboard.');
      })
      .catch(error => toast(error?.message || 'Could not copy PR summary.'));
    return;
  }
  const copyPatch = event.target.closest('[data-copy-patch]');
  if (copyPatch && selectedData?.task) {
    const taskId = selectedData.task.id;
    copyPatch.disabled = true;
    fetch(`/api/tasks/${encodeURIComponent(taskId)}/patch`, { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `Patch export failed (${res.status}).`);
        }
        return res.text();
      })
      .then(patchText => navigator.clipboard.writeText(patchText))
      .then(() => {
        copyPatch.classList.add('copied');
        copyPatch.textContent = 'Copied ✓';
        clearTimeout(copyCodeTimers.get(copyPatch));
        copyCodeTimers.set(copyPatch, setTimeout(() => {
          copyPatch.classList.remove('copied');
          copyPatch.textContent = 'Copy patch';
        }, 1800));
        toast('Patch copied.');
      })
      .catch(error => toast(error?.message || 'Could not copy patch.'))
      .finally(() => { copyPatch.disabled = false; });
    return;
  }
  const stripAction = event.target.closest('[data-strip-action]');
  if (stripAction) {
    const task = selectedData?.task;
    if (task && stripAction.dataset.stripAction === 'compact') compactTaskAction(task);
    else if (task && stripAction.dataset.stripAction === 'undo') {
      confirmModal({
        title: 'Undo latest workspace checkpoint?',
        message: 'This resets workspace files to the previous git checkpoint and discards uncommitted edits.',
        confirmLabel: 'Undo checkpoint',
        danger: true,
      }).then(ok => { if (ok) rewindTaskAction(task, 1); });
    }
    else if (task && stripAction.dataset.stripAction === 'fork') forkTaskAction(task);
    else if (task && stripAction.dataset.stripAction === 'save-skill') saveTaskAsSkillAction(task);
    return;
  }
  const wrapCode = event.target.closest('[data-wrap-code]');
  if (wrapCode) {
    const pre = wrapCode.closest('.message-code-block')?.querySelector('pre.message-code');
    if (pre) {
      const wrapped = pre.classList.toggle('is-wrapped');
      wrapCode.setAttribute('aria-pressed', String(wrapped));
      wrapCode.classList.toggle('is-active', wrapped);
    }
    return;
  }
  const collapseCode = event.target.closest('[data-collapse-code]');
  if (collapseCode) {
    const block = collapseCode.closest('.message-code-block');
    if (block) {
      const collapsed = block.classList.toggle('is-collapsed');
      collapseCode.setAttribute('aria-expanded', String(!collapsed));
      collapseCode.textContent = collapsed ? 'Expand' : 'Collapse';
    }
    return;
  }
  const codeHeaderClick = event.target.closest('.message-code-header');
  if (codeHeaderClick && !event.target.closest('button')) {
    const btn = codeHeaderClick.querySelector('[data-collapse-code]');
    if (btn) { btn.click(); return; }
  }
  const copyCode = event.target.closest('[data-copy-code]');
  if (copyCode) {
    const fullCopyText = copyCode.dataset.copyFullId && window.__g0dFileCopyStore?.get(copyCode.dataset.copyFullId);
    const codeEl = copyCode.closest('.message-code-block')?.querySelector('pre code') || copyCode.closest('.file-card')?.querySelector('pre code');
    const textToCopy = typeof fullCopyText === 'string' ? fullCopyText : codeEl?.textContent;
    if (typeof textToCopy === 'string') {
      if (!copyCode.dataset.defaultLabel) copyCode.dataset.defaultLabel = copyCode.textContent.trim() || 'Copy';
      navigator.clipboard.writeText(textToCopy).then(() => {
        copyCode.classList.add('copied');
        copyCode.textContent = 'Copied ✓';
        clearTimeout(copyCodeTimers.get(copyCode));
        copyCodeTimers.set(copyCode, setTimeout(() => {
          copyCode.classList.remove('copied');
          copyCode.textContent = copyCode.dataset.defaultLabel || 'Copy';
        }, 1800));
        toast('Code copied.');
      }).catch(() => toast('Copy unavailable. Select the code block to copy it.'));
    }
    return;
  }
  const zoomImg = event.target.closest('[data-zoom-image]');
  if (zoomImg) {
    const overlay = document.createElement('div');
    overlay.className = 'preview-overlay';
    overlay.innerHTML = `<div class="preview-frame image-lightbox-frame"><div class="preview-toolbar"><span>${escapeHTML(zoomImg.dataset.zoomName || 'Image')}</span><button type="button" class="icon-button" aria-label="Close image preview">×</button></div><div class="image-lightbox-body"><img src="${escapeHTML(zoomImg.dataset.zoomImage)}" alt="${escapeHTML(zoomImg.dataset.zoomName || 'Image preview')}"></div></div>`;
    document.body.appendChild(overlay);
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    const close = () => { document.removeEventListener('keydown', onKey); overlay.remove(); };
    document.addEventListener('keydown', onKey);
    overlay.querySelector('.icon-button').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    return;
  }
  const mentionFileBtn = event.target.closest('[data-mention-file]');
  if (mentionFileBtn) {
    const filePath = mentionFileBtn.dataset.mentionFile;
    const input = $('#composer-input');
    if (filePath && input) {
      const prefix = input.value && !/\s$/.test(input.value) ? ' ' : '';
      input.value = `${input.value}${prefix}@${filePath} `;
      captureComposerDraft();
      resizeComposer();
      renderComposer();
      input.focus();
      toast(`Mentioned @${filePath}`);
    }
    return;
  }
  const openFileBtn = event.target.closest('[data-open-workspace-file]');
  if (openFileBtn && selectedId) {
    const filePath = openFileBtn.dataset.openWorkspaceFile;
    const lineNum = Number(openFileBtn.dataset.openWorkspaceLine || 0);
    fileSelections.set(selectedId, filePath);
    if (Number.isInteger(lineNum) && lineNum > 0) {
      const page = Math.floor((lineNum - 1) / 300);
      filePages.set(`${selectedId}:${filePath}`, page);
      filePages.set(`${selectedId}:${filePath}:pane-left`, page);
      fileJumpTarget = { path: filePath, line: lineNum };
    } else {
      fileJumpTarget = null;
    }
    chooseTab('files');
    renderFileTree();
    renderFilePreview();
    return;
  }
  const toggleDockBtn = event.target.closest('[data-toggle-artifact-dock]');
  if (toggleDockBtn && lastDetectedArtifact) {
    if (lastDetectedArtifact.source === 'agent-browser' && window.G0DBrowserLive?.toggle) {
      window.G0DBrowserLive.toggle();
    } else if (artifactDockState.open) {
      closeArtifactDock({ recordDismiss: true });
    } else if (lastDetectedArtifact.source === 'agent-browser') {
      openAgentBrowserDock(lastDetectedArtifact);
    } else if (lastDetectedArtifact.source === 'workspace') {
      openLivePreview({ taskId: lastDetectedArtifact.taskId, entry: lastDetectedArtifact.entry, title: lastDetectedArtifact.title, artifactKey: lastDetectedArtifact.artifactKey });
    } else {
      openLivePreview({ html: lastDetectedArtifact.html, files: lastDetectedArtifact.files, entry: lastDetectedArtifact.entry, title: lastDetectedArtifact.title, artifactKey: lastDetectedArtifact.artifactKey });
    }
    return;
  }
  const wsPreviewBtn = event.target.closest('[data-workspace-preview]');
  if (wsPreviewBtn && selectedId) {
    openLivePreview({ taskId: selectedId, entry: wsPreviewBtn.dataset.workspacePreview });
    return;
  }
  const reconcileBtn = event.target.closest('[data-reconcile-unknown]');
  if (reconcileBtn && selectedData?.task) {
    const tid = reconcileBtn.dataset.reconcileUnknown;
    reconcileBtn.disabled = true;
    toast('Reconciling interrupted operations & resuming…');
    api(`/api/tasks/${encodeURIComponent(tid)}/reconcile`, {
      method: 'POST',
      body: JSON.stringify({ resolution: 'failed', resume: true })
    }).then(() => refresh()).catch(err => {
      toast(err.message || 'Could not reconcile operations.');
      reconcileBtn.disabled = false;
    });
    return;
  }
  const continueBtn = event.target.closest('[data-continue-output]');
  if (continueBtn && selectedData?.task) {
    const tid = continueBtn.dataset.continueOutput;
    continueBtn.disabled = true;
    toast('Continuing from where it stopped…');
    api(`/api/tasks/${encodeURIComponent(tid)}/message`, {
      method: 'POST',
      body: JSON.stringify({ message: 'Continue seamlessly from the exact character where you stopped without repeating anything.', messageId: crypto.randomUUID(), mode: 'queue' })
    }).then(() => refresh()).catch(err => {
      toast(err.message || 'Could not continue response.');
      continueBtn.disabled = false;
    });
    return;
  }
  const inlineCrown = event.target.closest('[data-inline-crown]');
  if (inlineCrown && selectedData?.task) {
    const winnerId = inlineCrown.dataset.inlineCrown;
    const raceId = inlineCrown.dataset.inlineRaceId || null;
    inlineCrown.disabled = true;
    api(`/api/tasks/${encodeURIComponent(selectedData.task.id)}/race-crown`, {
      method: 'POST',
      body: JSON.stringify({ winnerId, raceId })
    }).then(res => {
      const inlineTaskId = selectedData.task.id;
      const lbl = providerById(winnerId)?.label || winnerId;
      const d = res.delta >= 0 ? `+${res.delta}` : String(res.delta);
      toast(`👑 Crowned ${lbl} (${d} Elo → ${res.eloAfter} · ${res.tier?.label || 'Ranked'})`);
      inlineCrown.textContent = `👑 Crowned (${d})`;
      window.G0DConclave?.loadLeaderboard?.();
      window.G0DConclave?.loadSnapshot?.(inlineTaskId);
      if (res.task && selectedData?.task?.id === inlineTaskId) selectedData.task = res.task;
    }).catch(err => {
      toast(err.message || 'Could not crown contender.');
      inlineCrown.disabled = false;
    });
    return;
  }
  const regenBtn = event.target.closest('[data-regenerate-last]');
  if (regenBtn && selectedData?.task) {
    const task = selectedData.task;
    if (task.workspaceKind !== 'conversation' || ACTIVE.has(task.status) || task.draining || isCrewBusy(task)) return;
    const lastFollowup = task.followups?.at(-1);
    const messageId = lastFollowup ? lastFollowup.id : 'objective';
    const message = lastFollowup ? lastFollowup.message : task.objective;
    regenBtn.disabled = true;
    toast('Regenerating response…');
    api(`/api/tasks/${encodeURIComponent(task.id)}/rewind`, {
      method: 'POST',
      body: JSON.stringify({ messageId, revision: task.conversationRevision || 0, message, regenerate: true })
    }).then(() => refresh()).catch(err => {
      toast(err.message || 'Could not regenerate response.');
      regenBtn.disabled = false;
    });
    return;
  }
  if (event.target.closest('[data-open-conclave]')) {
    window.G0DConclave?.open?.();
    return;
  }
  if (event.target.closest('[data-open-privacy-settings]')) {
    openSettings('privacy');
    return;
  }
  const saveTurnSkillBtn = event.target.closest('[data-save-turn-skill]');
  if (saveTurnSkillBtn && selectedData?.task) {
    const msgEl = saveTurnSkillBtn.closest('.message-assistant');
    const msgText = msgEl?.querySelector('.copy-response[data-copy-text]')?.dataset.copyText || msgEl?.querySelector('.message-body')?.innerText || '';
    const stripMd = s => String(s || '').replace(/^#+\s*/, '').replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim();
    const firstHeading = msgText.split('\n').map(stripMd).find(Boolean) || '';
    const taskTitleClean = stripMd(selectedData.task.title || '');
    const preferredSlug = (firstHeading.length <= 42 && !/^response from\b/i.test(firstHeading))
      ? firstHeading
      : (taskTitleClean || firstHeading || 'saved-playbook');
    saveTaskAsSkillAction(selectedData.task, '', {
      name: preferredSlug.slice(0, 36),
      description: (firstHeading && !/^response from\b/i.test(firstHeading) ? firstHeading : taskTitleClean || firstHeading).slice(0, 140),
      instructions: msgText.trim(),
    });
    return;
  }
  const cmdRerunBtn = event.target.closest('[data-cmd-rerun]');
  if (cmdRerunBtn) {
    const cmd = String(cmdRerunBtn.dataset.cmdRerun || '').trim();
    if (cmd) {
      chooseTab('timeline');
      const input = $('#composer-input');
      if (input) {
        input.value = `Re-run \`${cmd}\` and report the result.`;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        requestAnimationFrame(() => {
          input.focus();
          try { input.setSelectionRange(input.value.length, input.value.length); } catch {}
        });
        toast('Command loaded into composer — press Enter to re-run.');
      }
    }
    return;
  }
  const cmdFixBtn = event.target.closest('[data-cmd-fix]');
  if (cmdFixBtn) {
    const cmd = String(cmdFixBtn.dataset.cmdFix || '').trim();
    const exitCode = String(cmdFixBtn.dataset.cmdExit || '?');
    const tail = String(cmdFixBtn.dataset.cmdOutput || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').trim();
    if (cmd) {
      chooseTab('timeline');
      const input = $('#composer-input');
      if (input) {
        input.value = `Fix the failing command \`${cmd}\` (exit ${exitCode})${tail ? `:\n\`\`\`\n${tail}\n\`\`\`` : '.'}`;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        requestAnimationFrame(() => {
          input.focus();
          try { input.setSelectionRange(input.value.length, input.value.length); } catch {}
        });
        toast('Failing command loaded into composer — press Enter to fix.');
      }
    }
    return;
  }
  const expandThinkBtn = event.target.closest('[data-expand-thinking]');
  if (expandThinkBtn) {
    event.preventDefault();
    event.stopPropagation();
    const block = expandThinkBtn.closest('.thinking-block');
    if (block) {
      if (!block.open) block.open = true;
      const nextTall = !block.classList.contains('is-tall');
      block.classList.toggle('is-tall', nextTall);
      if (block.classList.contains('thinking-live')) {
        streamThinkingExpanded = true;
        streamThinkingTall = nextTall;
      }
      expandThinkBtn.setAttribute('aria-pressed', String(nextTall));
      expandThinkBtn.textContent = nextTall ? '⤡' : '⤢';
      expandThinkBtn.title = nextTall ? 'Restore thinking box height' : 'Expand thinking box height';
      expandThinkBtn.setAttribute('aria-label', nextTall ? 'Restore thinking box height' : 'Expand thinking box height');
      const body = block.querySelector('.thinking-body');
      if (body) {
        body.style.height = '';
        if (block.classList.contains('thinking-live') && streamThinkingPinned) {
          body.scrollTop = body.scrollHeight;
          requestAnimationFrame(() => { if (streamThinkingPinned) body.scrollTop = body.scrollHeight; });
        }
      }
    }
    return;
  }
  const followThinkBtn = event.target.closest('[data-thinking-follow]');
  if (followThinkBtn) {
    event.preventDefault();
    event.stopPropagation();
    streamThinkingPinned = true;
    followThinkBtn.classList.add('hidden');
    const pre = followThinkBtn.closest('.thinking-block')?.querySelector('.thinking-body');
    if (pre) pre.scrollTop = pre.scrollHeight;
    return;
  }
  const openLiveThinkBtn = event.target.closest('[data-open-live-thinking]');
  if (openLiveThinkBtn) {
    streamThinkingExpanded = true;
    streamThinkingTall = true;
    streamThinkingPinned = true;
    updateLiveStreamSlot();
    const liveDetails = $('.thinking-block.thinking-live');
    if (liveDetails) {
      liveDetails.open = true;
      liveDetails.classList.add('is-tall');
      const expBtn = liveDetails.querySelector('[data-expand-thinking]');
      if (expBtn) {
        expBtn.setAttribute('aria-pressed', 'true');
        expBtn.textContent = '⤡';
        expBtn.title = 'Restore thinking box height';
        expBtn.setAttribute('aria-label', 'Restore thinking box height');
      }
      liveDetails.querySelector('[data-thinking-follow]')?.classList.add('hidden');
      liveDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const pre = liveDetails.querySelector('.thinking-body');
      if (pre) {
        pre.style.height = '';
        pre.scrollTop = pre.scrollHeight;
        requestAnimationFrame(() => { if (streamThinkingPinned) pre.scrollTop = pre.scrollHeight; });
      }
    }
    return;
  }
  const mermaidTabBtn = event.target.closest('[data-mermaid-tab]');
  if (mermaidTabBtn) {
    const blockEl = mermaidTabBtn.closest('.mermaid-inline-block');
    const mode = mermaidTabBtn.dataset.mermaidTab === 'source' ? 'source' : 'diagram';
    if (blockEl) {
      blockEl.dataset.mermaidMode = mode;
      blockEl.querySelectorAll('[data-mermaid-tab]').forEach(btn => {
        const active = btn.dataset.mermaidTab === mode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      const canvasEl = blockEl.querySelector('.mermaid-inline-canvas');
      const preEl = blockEl.querySelector('pre.message-code');
      canvasEl?.classList.toggle('hidden', mode !== 'diagram');
      preEl?.classList.toggle('hidden', mode !== 'source');
    }
    return;
  }
  const planCommentBtn = event.target.closest('[data-plan-comment]');
  if (planCommentBtn) {
    const snippet = String(planCommentBtn.dataset.planComment || '').trim();
    const input = $('#composer-input');
    if (input && snippet) {
      const prefix = `Regarding plan step "${snippet}": `;
      const existing = input.value.trim();
      input.value = existing ? `${existing}\n${prefix}` : prefix;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch {}
      toast('Added plan note to composer — refine or approve when ready.');
    }
    return;
  }
  const previewCodeBtn = event.target.closest('[data-preview-code]');
  if (previewCodeBtn) {
    const blockEl = previewCodeBtn.closest('.message-code-block');
    const msgEl = previewCodeBtn.closest('.message-assistant');
    const codeEl = blockEl?.querySelector('pre code');
    if (codeEl) {
      const sourceText = String(codeEl.textContent || '');
      if (!sourceText.trim()) {
        toast('Nothing to preview — code block is empty.');
        return;
      }
      const lang = (previewCodeBtn.dataset.previewLang || 'html').toLowerCase();
      if (lang === 'mermaid') {
        const svg = typeof window.renderMermaidToSvg === 'function' ? window.renderMermaidToSvg(sourceText) : null;
        if (!svg) {
          toast('Could not render Mermaid diagram — check diagram syntax.');
          return;
        }
        openLivePreview({ html: svg, files: { 'diagram.mmd': sourceText, 'diagram.svg': svg }, entry: 'diagram.svg', title: 'Mermaid Diagram', auto: false });
        return;
      }
      const rawMsgText = msgEl?.querySelector('.copy-response')?.dataset.copyText || '';
      const bundle = lang === 'svg'
        ? { html: codeEl.textContent, files: { 'preview.svg': codeEl.textContent }, entry: 'preview.svg', title: 'preview.svg' }
        : (rawMsgText ? extractArtifactBundle(rawMsgText) : null) || (msgEl ? extractBundleFromMessageElement(msgEl, blockEl) : null);
      if (bundle) {
        openLivePreview({ html: bundle.html, files: bundle.files, entry: bundle.entry, title: bundle.title, auto: false });
      } else {
        openLivePreview({ html: codeEl.textContent, title: lang === 'svg' ? 'preview.svg' : 'preview.html', auto: false });
      }
    }
    return;
  }
  const previewBtn = event.target.closest('[data-preview-content]');
  if (previewBtn) {
    try {
      const html = decodeURIComponent(escape(atob(previewBtn.dataset.previewContent)));
      const fileTitle = previewBtn.closest('.file-card')?.querySelector('.file-card-path')?.textContent?.trim() || 'preview.html';
      openLivePreview({ html, title: fileTitle });
    } catch { toast('Preview failed.'); }
    return;
  }
  if (event.target.closest('[data-source-preview]')) { openSourceReview(); return; }
  const undoSource = event.target.closest('[data-source-undo]');
  if (undoSource) { openSourceReview('undo', undoSource.dataset.sourceUndo); return; }
  const inspectSource = event.target.closest('[data-source-inspect]');
  if (inspectSource) { inspectSourceApplication(inspectSource.dataset.sourceInspect); return; }
  const removeMessage = event.target.closest('[data-remove-message]');
  if (removeMessage && selectedId) {
    const taskId = selectedId;
    removeMessage.disabled = true;
    api(`/api/tasks/${encodeURIComponent(taskId)}/message`, { method: 'DELETE', body: JSON.stringify({ messageId: removeMessage.dataset.removeMessage }) })
      .then(() => refresh()).catch(error => { toast(error.message); removeMessage.disabled = false; });
    return;
  }
  const close = event.target.closest('[data-close]');
  if (close) { document.getElementById(close.dataset.close)?.close(); return; }
  const menuTrigger = event.target.closest('[data-task-menu-trigger]');
  if (menuTrigger) {
    event.stopPropagation();
    openTaskRowMenu(menuTrigger.closest('.task-item-row'));
    return;
  }
  const taskButton = event.target.closest('[data-select-task]');
  if (taskButton) { selectTask(taskButton.dataset.selectTask); return; }
  const starter = event.target.closest('[data-starter-prompt]');
  if (starter) {
    const input = $('#composer-input');
    if (input) { input.value = starter.dataset.starterPrompt; input.focus(); resizeComposer(); renderComposer(); }
    return;
  }
  const fixture = event.target.closest('[data-create-fixture]');
  if (fixture) { if ($('#settings-dialog')?.open) $('#settings-dialog').close(); openCreate(fixture.dataset.createFixture); return; }
  const source = event.target.closest('[data-create-source]');
  if (source) { setCreateSource(source.dataset.createSource); return; }
  const action = event.target.closest('[data-action]');
  if (action) { taskAction(action.dataset.action); return; }
  const tab = event.target.closest('[data-tab]');
  if (tab) { chooseTab(tab.dataset.tab); return; }
  if (event.target.closest('[data-mobile-inspector]')) setInspector(true, true);
});

$('#source-review-confirm').addEventListener('click', confirmSourceReview);
$('#source-review-files').addEventListener('change', event => {
  const input = event.target.closest('[data-source-file]'), review = sourceReview;
  if (!input || review?.mode !== 'apply' || !review.files || sourceActionBusy || review.failed) return;
  const file = review.files[Number(input.dataset.sourceFile)];
  if (file && !file.conflict) { if (input.checked) review.selected.add(file.path); else review.selected.delete(file.path); }
  updateSourceSelection();
});
$('#source-select-all').addEventListener('click', () => {
  if (!sourceReview?.selected || sourceActionBusy || sourceReview.failed) return;
  sourceReview.selected = new Set(sourceReview.files.filter(file => !file.conflict).map(file => file.path)); updateSourceSelection();
});
$('#source-select-none').addEventListener('click', () => {
  if (!sourceReview?.selected || sourceActionBusy || sourceReview.failed) return;
  sourceReview.selected.clear(); updateSourceSelection();
});
$('#source-review-dialog').addEventListener('close', () => { sourceReview = null; });
$('#crew-review-confirm').addEventListener('click', confirmCrewReview);
$('#crew-review-dialog').addEventListener('close', () => { crewReview = null; ($('[data-crew-review]') || $('#crew-details > summary'))?.focus({ preventScroll: true }); });

$('#command-open')?.addEventListener('click', openCommands);
$('#header-command-open')?.addEventListener('click', openCommands);
$('#conclave-toggle-btn')?.addEventListener('click', () => window.G0DConclave?.toggle());
$('#browser-toggle-btn')?.addEventListener('click', () => window.G0DBrowserLive?.toggle());
$('#command-palette-dialog')?.addEventListener('close', () => { if (commandReturnFocus?.isConnected && !commandReturnFocus.closest('[inert]')) commandReturnFocus.focus({ preventScroll: true }); });
$('#palette-input')?.addEventListener('input', () => { commandIndex = 0; renderCommands(); });
$('#palette-input')?.addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    commandIndex = event.key === 'Home' ? 0 : event.key === 'End' ? commandItems.length - 1 : Math.max(0, Math.min(commandItems.length - 1, commandIndex + (event.key === 'ArrowDown' ? 1 : -1)));
    renderCommands(); $(`#command-option-${commandIndex}`)?.scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter') {
    event.preventDefault();
    event.stopPropagation();
    runCommand(commandIndex >= 0 && commandIndex < commandItems.length ? commandIndex : 0);
  }
});
$('#command-palette-dialog')?.addEventListener('keydown', event => {
  if (event.isComposing || event.target === $('#palette-input')) return;
  if (event.key === 'Enter' && commandItems.length) {
    const opt = event.target?.closest?.('[data-command-index]');
    event.preventDefault();
    event.stopPropagation();
    runCommand(opt ? Number(opt.dataset.commandIndex) : (commandIndex >= 0 ? commandIndex : 0));
  }
});
$('#panel-changes').addEventListener('submit', event => {
  if (event.target.id === 'changes-commit-form') {
    event.preventDefault();
    if (selectedData?.task) commitWorkspaceAction(selectedData.task, $('#changes-commit-message')?.value || '');
  }
});
$('#panel-changes').addEventListener('keydown', event => {
  if (event.key === 'Escape' && event.target.id === 'changes-commit-message') {
    event.preventDefault();
    event.stopPropagation();
    commitFormOpen = false;
    changesSignature = '';
    if (selectedData) renderChanges(selectedData.diff || []);
  }
});
$('#panel-changes').addEventListener('change', event => { if (event.target.id === 'change-file') { changeSelections.set(selectedId, event.target.value); renderChanges(selectedData?.diff || []); $('#change-file')?.focus({ preventScroll: true }); } });
$('#panel-changes').addEventListener('submit', event => {
  const form = event.target.closest('[data-diff-comment-form]');
  if (!form) return;
  event.preventDefault();
  const note = form.querySelector('.diff-comment-input')?.value?.trim();
  if (!note) return;
  const ref = `@${form.dataset.commentPath}:L${form.dataset.commentLine}`;
  const input = $('#composer-input');
  if (input) {
    const prefix = input.value.trim() ? input.value.trimEnd() + '\n' : '';
    input.value = `${prefix}${ref} ${note}`;
    captureComposerDraft();
    resizeComposer();
    renderComposer();
  }
  diffCommentTarget = null;
  changesSignature = '';
  if (selectedData) renderChanges(selectedData.diff || []);
  toast(`Queued review note for ${ref} in composer.`);
});
document.addEventListener('click', event => {
  const splitBtn = event.target.closest('[data-split-view]');
  if (splitBtn) {
    const files = selectedData?.files || [];
    const current = fileSelections.get(selectedId);
    const other = files.find(f => f.path !== current);
    if (other) { splitPaneFile = other.path; renderFilePreview(); }
    return;
  }
  const closeSplit = event.target.closest('[data-close-split]');
  if (closeSplit) { splitPaneFile = null; renderFilePreview(); return; }
  const diffModeBtn = event.target.closest('[data-diff-view-mode]');
  if (diffModeBtn) {
    const mode = diffModeBtn.dataset.diffViewMode;
    if (mode === 'unified' || mode === 'split') {
      diffViewMode = mode;
      try { localStorage.setItem('g0dc0d3.diffViewMode', mode); } catch {}
      changesSignature = '';
      if (selectedData) renderChanges(selectedData.diff || []);
    }
    return;
  }
  const diffCommentBtn = event.target.closest('[data-diff-comment]');
  if (diffCommentBtn) {
    diffCommentTarget = {
      path: diffCommentBtn.dataset.commentPath,
      line: Number(diffCommentBtn.dataset.commentLine) || 1,
      side: diffCommentBtn.dataset.commentSide || 'new',
    };
    changesSignature = '';
    if (selectedData) renderChanges(selectedData.diff || []);
    setTimeout(() => $('.diff-comment-input')?.focus(), 0);
    return;
  }
  if (event.target.closest('[data-diff-comment-cancel]')) {
    diffCommentTarget = null;
    changesSignature = '';
    if (selectedData) renderChanges(selectedData.diff || []);
    return;
  }
  const diffItem = event.target.closest('[data-select-diff]');
  if (diffItem) { changeSelections.set(selectedId, diffItem.dataset.selectDiff); renderChanges(selectedData?.diff || []); return; }
  const viewChange = event.target.closest('[data-view-change]');
  if (viewChange) { changeSelections.set(selectedId, viewChange.dataset.viewChange); $$('.workspace-tab').find(tab => tab.dataset.tab === 'changes')?.click(); return; }
  const copyBtn = event.target.closest('[data-copy-text]');
  if (copyBtn) {
    if (!copyBtn.dataset.origHtml) copyBtn.dataset.origHtml = copyBtn.innerHTML;
    const isIconOnly = Boolean(copyBtn.querySelector('svg')) && !copyBtn.textContent.trim();
    navigator.clipboard.writeText(copyBtn.dataset.copyText).then(() => {
      copyBtn.classList.add('copied');
      if (isIconOnly) {
        copyBtn.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      } else {
        copyBtn.textContent = 'Copied ✓';
      }
      setTimeout(() => {
        copyBtn.classList.remove('copied');
        copyBtn.innerHTML = copyBtn.dataset.origHtml || 'Copy';
      }, 1500);
    }).catch(() => {});
    return;
  }
  const hunkBtn = event.target.closest('[data-hunk-action]');
  if (hunkBtn && selectedId && selectedData?.diff) {
    const filePath = hunkBtn.dataset.hunkPath;
    const hunkIndex = parseInt(hunkBtn.dataset.hunkIndex, 10);
    const action = hunkBtn.dataset.hunkAction;
    if (action === 'accept') {
      const hunkEl = hunkBtn.closest('.diff-hunk');
      const rKey = `${selectedId}:${filePath}:${hunkIndex}`;
      const reviewed = hunkEl?.classList.toggle('is-reviewed');
      if (reviewed) reviewedHunks.add(rKey);
      else reviewedHunks.delete(rKey);
      hunkBtn.setAttribute('aria-pressed', String(Boolean(reviewed)));
      toast(reviewed ? 'Hunk marked reviewed.' : 'Hunk review mark cleared.');
      return;
    }
    const entry = selectedData.diff.find(d => d.path === filePath);
    if (!entry || entry.before == null || entry.after == null) {
      toast('Hunk-level reject is only available for modified files.');
      return;
    }
    const newContent = reconstructFileWithHunkAction(entry.before, entry.after, hunkIndex, action);
    if (newContent == null) return;
    const taskId = selectedId;
    hunkBtn.disabled = true;
    api(`/api/tasks/${encodeURIComponent(taskId)}/hunk`, {
      method: 'POST', body: JSON.stringify({ path: filePath, content: newContent })
    }).then(result => {
      if (result.diff && selectedId === taskId && selectedData) { selectedData.diff = result.diff; changesSignature = ''; renderChanges(result.diff); }
    }).catch(err => { toast(err.message || 'Hunk edit failed'); })
    .finally(() => { hunkBtn.disabled = false; });
    return;
  }
}, true);
$('#panel-files').addEventListener('input',event=>{if(event.target.id==='file-filter'){fileQueries.set(selectedId,event.target.value);renderFileTree();}});
let composerAttachments = [];
let composerFileAttachments = [];

function clearComposerAttachments() {
  composerAttachments = [];
  composerFileAttachments = [];
  renderComposerAttachments();
}

function renderComposerAttachments() {
  const tray = $('#composer-attachments');
  if (!tray) return;
  const total = composerAttachments.length + composerFileAttachments.length;
  tray.classList.toggle('hidden', !total);
  if (!total) { tray.innerHTML = ''; renderComposer(); return; }
  const imgChips = composerAttachments.map((att, idx) =>
    `<span class="attachment-chip" role="listitem"><img class="attachment-thumb" src="${escapeHTML(att.dataUrl)}" alt="${escapeHTML(att.name)}"><span class="attachment-name">${escapeHTML(att.name)}</span><button type="button" class="icon-button attachment-remove" data-remove-attachment="${idx}" aria-label="Remove ${escapeHTML(att.name)}">×</button></span>`
  );
  const fileChips = composerFileAttachments.map((f, idx) =>
    `<span class="attachment-chip attachment-file-chip" role="listitem"><span class="attachment-file-icon" aria-hidden="true">📄</span><span class="attachment-name" title="${escapeHTML(f.name)}">${escapeHTML(f.name)}</span><span class="attachment-file-size">${escapeHTML(f.meta || '')}</span><button type="button" class="icon-button attachment-remove" data-remove-file-attachment="${idx}" aria-label="Remove ${escapeHTML(f.name)}">×</button></span>`
  );
  tray.innerHTML = [...imgChips, ...fileChips].join('');
  renderComposer();
}

async function encodeImageAttachment(file) {
  const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  const mediaType = allowed.has(file.type) ? file.type : 'image/png';
  const rawUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
  // Downscale large screenshots & strip EXIF via canvas (preserve GIF animation as-is if small).
  if (mediaType === 'image/gif' && rawUrl.length <= 3 * 1024 * 1024) {
    return { name: (file.name || 'pasted.gif').slice(0, 120), mediaType, dataUrl: rawUrl };
  }
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image data.'));
    el.src = rawUrl;
  });
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  const outType = mediaType === 'image/png' ? 'image/png' : 'image/jpeg';
  let dataUrl = canvas.toDataURL(outType, 0.88);
  if (dataUrl.length > 3.5 * 1024 * 1024) dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  const finalType = dataUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : outType;
  return { name: (file.name || `screenshot.${finalType === 'image/png' ? 'png' : 'jpg'}`).slice(0, 120), mediaType: finalType, dataUrl };
}

async function addComposerFiles(fileList, sourceLabel = '') {
  const files = [...(fileList || [])].filter(Boolean);
  if (!files.length) return 0;
  const startScope = composerScope;
  const startVersion = selectionVersion;
  let added = 0;
  for (const file of files) {
    if (composerScope !== startScope || selectionVersion !== startVersion) return added;
    if (/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
      if (composerAttachments.length >= 4) { toast('Up to 4 images per message.'); continue; }
      try {
        const encoded = await encodeImageAttachment(file);
        if (composerScope !== startScope || selectionVersion !== startVersion) return added;
        composerAttachments.push(encoded);
        added++;
      } catch (err) {
        toast(err.message || 'Could not attach image.');
      }
      continue;
    }
    if (composerFileAttachments.length >= 6) { toast('Up to 6 document/code files per message.'); continue; }
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    if (isPdf) {
      if (file.size > 6 * 1024 * 1024) { toast(`${file.name} exceeds the 6 MB PDF limit.`); continue; }
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result || ''));
          r.onerror = () => reject(new Error('Could not read PDF.'));
          r.readAsDataURL(file);
        });
        if (composerScope !== startScope || selectionVersion !== startVersion) return added;
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        const res = await api('/api/attachments/extract', { method: 'POST', body: JSON.stringify({ name: file.name, dataBase64: base64 }) });
        if (composerScope !== startScope || selectionVersion !== startVersion) return added;
        const text = res.text || '[No extractable text found in PDF — paste a screenshot for vision analysis.]';
        composerFileAttachments.push({ name: file.name.slice(0, 120), content: text, meta: `${res.pages || 1}p · ${(text.length / 1024).toFixed(1)} KB` });
        added++;
      } catch (err) {
        if (composerScope === startScope && selectionVersion === startVersion) {
          toast(err.message || `Could not extract text from ${file.name}.`);
        }
      }
      continue;
    }
    if (file.size > 512 * 1024) { toast(`${file.name} is too large (max 512 KB for text/code files).`); continue; }
    try {
      let text = await file.text();
      if (composerScope !== startScope || selectionVersion !== startVersion) return added;
      if (text.includes('\u0000')) { toast(`${file.name} appears to be binary — attach images, PDFs, or text/code files.`); continue; }
      if (text.length > 120000) text = text.slice(0, 120000) + '\n[…truncated at 120,000 chars…]';
      const kb = Math.max(0.1, text.length / 1024).toFixed(1);
      composerFileAttachments.push({ name: (file.name || 'file.txt').slice(0, 120), content: text, meta: `${kb} KB` });
      added++;
    } catch {
      if (composerScope === startScope && selectionVersion === startVersion) toast(`Could not read ${file.name}.`);
    }
  }
  if (added && composerScope === startScope && selectionVersion === startVersion) {
    renderComposerAttachments();
    if (sourceLabel) toast(`Attached ${added} ${sourceLabel}file${added === 1 ? '' : 's'}.`);
  }
  return added;
}

$('#composer-attach-image')?.addEventListener('click', () => $('#composer-image-input')?.click());
$('#composer-image-input')?.addEventListener('change', event => {
  addComposerFiles(event.target.files);
  event.target.value = '';
});
$('#composer-attachments')?.addEventListener('click', event => {
  const rm = event.target.closest('[data-remove-attachment]');
  if (rm) {
    const idx = Number(rm.dataset.removeAttachment);
    if (Number.isInteger(idx) && idx >= 0 && idx < composerAttachments.length) {
      composerAttachments.splice(idx, 1);
      renderComposerAttachments();
    }
    return;
  }
  const rmFile = event.target.closest('[data-remove-file-attachment]');
  if (rmFile) {
    const idx = Number(rmFile.dataset.removeFileAttachment);
    if (Number.isInteger(idx) && idx >= 0 && idx < composerFileAttachments.length) {
      composerFileAttachments.splice(idx, 1);
      renderComposerAttachments();
    }
  }
});
$('#composer-input')?.addEventListener('paste', event => {
  const items = [...(event.clipboardData?.items || [])];
  const files = items.filter(it => it.kind === 'file').map(it => it.getAsFile()).filter(Boolean);
  if (files.length) {
    event.preventDefault();
    addComposerFiles(files, 'pasted ');
  }
});
$('#composer-form')?.addEventListener('dragover', event => {
  if ([...(event.dataTransfer?.types || [])].includes('Files')) {
    event.preventDefault();
    $('#composer-form').classList.add('is-drop-target');
  }
});
$('#composer-form')?.addEventListener('dragleave', event => {
  if (!event.currentTarget.contains(event.relatedTarget)) {
    $('#composer-form').classList.remove('is-drop-target');
  }
});
$('#composer-form')?.addEventListener('drop', event => {
  $('#composer-form').classList.remove('is-drop-target', 'is-folder-drop-target');
  const files = [...(event.dataTransfer?.files || [])];
  if (files.length) {
    event.preventDefault();
    addComposerFiles(files, 'dropped ');
    return;
  }
  const uriRaw = (event.dataTransfer?.getData('text/uri-list') || event.dataTransfer?.getData('text/plain') || '').trim();
  if (uriRaw) {
    const firstLine = uriRaw.split(/\r?\n/).find(l => l && !l.startsWith('#')) || '';
    const candidate = firstLine.startsWith('file://') ? decodeURIComponent(firstLine.replace(/^file:\/\/(?:localhost)?/i, '')) : firstLine;
    if (/^(\/|[A-Za-z]:[\\/])/.test(candidate)) {
      event.preventDefault();
      handleDroppedFolderPath(candidate);
    }
  }
});

$('#new-task')?.addEventListener('click', newConversation);
$('#rename-task-btn')?.addEventListener('click', () => {
  if (selectedData?.task) startInlineRename(selectedData.task, $('#selected-title'));
});
$('#selected-title')?.addEventListener('dblclick', () => {
  if (selectedData?.task) startInlineRename(selectedData.task, $('#selected-title'));
});
$('#new-thread').addEventListener('click', newConversation);
$('#sidebar-brand')?.addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  newConversation();
});
$('#header-airgap-pill')?.addEventListener('click', () => openSettings('tools'));
$('#todo-strip > summary')?.addEventListener('click', () => {
  const el = $('#todo-strip');
  if (el?.dataset.toggleKey) {
    todoStripUiState.userToggled.set(el.dataset.toggleKey, !el.open);
  }
});
$('#todo-strip')?.addEventListener('toggle', (event) => {
  const el = event.currentTarget;
  const sum = el.querySelector('summary');
  if (sum) sum.setAttribute('aria-expanded', String(el.open));
});
$('#todo-strip-dismiss')?.addEventListener('click', async (event) => {
  event.preventDefault();
  event.stopPropagation();
  const taskId = selectedData?.task?.id || selectedId;
  if (!taskId) return;
  setVisible('#todo-strip', false);
  if (selectedData?.task) selectedData.task.todos = [];
  try {
    await api(`/api/tasks/${encodeURIComponent(taskId)}/todos-clear`, { method: 'POST', body: '{}' });
  } catch {}
});
wireHomeDashboard();
$('#panel-timeline')?.addEventListener('click', (event) => {
  const forkBtn = event.target.closest('[data-fork-from-seq]');
  if (forkBtn && selectedData?.task) {
    event.preventDefault();
    const seq = Number(forkBtn.dataset.forkFromSeq);
    if (Number.isInteger(seq) && seq > 0) {
      void forkTaskAction(selectedData.task, { upToSeq: seq });
    }
  }
});
$('#composer-form').addEventListener('submit', submitMessage);
$('#composer-input').addEventListener('input', () => {
  captureComposerDraft();
  composerErrors.delete(selectedId || 'welcome');
  resizeComposer();
  renderComposer();
});
$('#composer-input').addEventListener('keydown', (event) => {
  if (composerAutocompleteState.handleKeydown?.(event)) return;
  if (event.key === 'Tab' && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    if (typeof cyclePermissionMode === 'function') cyclePermissionMode();
    return;
  }
  if (event.key !== 'Enter' || event.isComposing || event.altKey) return;
  if (qolPrefs.sendKey === 'mod_enter') {
    if (!event.metaKey && !event.ctrlKey) return;
  } else if (event.shiftKey) {
    return;
  }
  if (composerAutocompleteState.visible && composerAutocompleteState.shouldDeferEnter()) {
    if (!event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      composerAutocompleteState.accept?.();
      return;
    }
    composerAutocompleteState.hide?.();
  }
  event.preventDefault();
  const sendBtn = $('#composer-send');
  if (sendBtn && !sendBtn.disabled && sendBtn.dataset.composerStop !== '1') {
    $('#composer-form').requestSubmit();
  }
});
$('#composer-project').addEventListener('click', (event) => {
  event.stopPropagation();
  toggleProjectPopover();
});
$('#project-new-task').addEventListener('click',()=>{ $('#project-dialog').close(); openCreate(undefined,{source:'project', objective:$('#composer-input').value,composerOrigin:selectedId || 'welcome'}); });
$('#project-dialog').addEventListener('close',()=>$('#composer-project').focus());
$('#composer-permissions').addEventListener('click',()=>openSettings('tools'));
$('#composer-plan-mode')?.addEventListener('click',()=>togglePlanMode(selectedData?.task || null));
$('#plan-approve-build')?.addEventListener('click',()=>approvePlanAndBuild(selectedData?.task || null));
$('#plan-keep-refining')?.addEventListener('click',()=>{
  const task = selectedData?.task;
  if (task) planBannerDismissedVersion.set(task.id, Number(task.version));
  setVisible('#plan-ready-banner', false);
  $('#composer-input')?.focus();
});
$('#composer-ultra').addEventListener('click',()=>toggleUltra(selectedData?.task || null));
$('#composer-recovery-settings').addEventListener('click',()=>openSettings('recovery'));
$('#inspector-recovery-settings').addEventListener('click',()=>openSettings('recovery'));
$('#composer-model').addEventListener('click', openModels);
$('#composer-options-toggle')?.addEventListener('click', (event) => {
  event.stopPropagation();
  const shell = $('#composer-shell');
  setComposerOptionsOpen(!shell?.classList.contains('composer-options-open'));
});
document.addEventListener('click', (event) => {
  const shell = $('#composer-shell');
  if (!shell?.classList.contains('composer-options-open')) return;
  if (event.target.closest('#composer-shell, #effort-popover, #ultra-popover, #project-popover, #model-picker, dialog[open]')) return;
  setComposerOptionsOpen(false);
});
function closeUltraPopover() {
  const pop = $('#ultra-popover');
  if (!pop || pop.classList.contains('hidden')) return;
  pop.classList.add('hidden');
  $('#composer-race')?.setAttribute('aria-expanded', 'false');
  lastDialogCloseAt = Date.now();
}

function resolveAnchorRect(btn) {
  const rect = btn?.getBoundingClientRect?.();
  if (rect && (rect.width > 0 || rect.height > 0)) return rect;
  const toggleRect = $('#composer-options-toggle')?.getBoundingClientRect?.();
  if (toggleRect && (toggleRect.width > 0 || toggleRect.height > 0)) return toggleRect;
  const formRect = $('#composer-form')?.getBoundingClientRect?.();
  if (formRect && (formRect.width > 0 || formRect.height > 0)) return formRect;
  return { left: 16, top: Math.max(180, window.innerHeight - 120), width: 100, height: 32 };
}

function positionUltraPopover() {
  const pop = $('#ultra-popover');
  const btn = $('#composer-race');
  if (!pop || !btn || pop.classList.contains('hidden')) return;
  const rect = resolveAnchorRect(btn);
  const popW = Math.min(368, window.innerWidth - 24);
  const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.left));
  const bottom = Math.min(window.innerHeight - 180, Math.max(12, window.innerHeight - rect.top + 8));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.bottom = `${Math.round(bottom)}px`;
}

function activeUltraMode(task) {
  const racing = task ? task.answerRace : RecoveryUI.preferences().answerRace;
  if (racing) return 'manual_arena';
  return state.router?.mode || ultraRouterData?.settings?.mode || 'off';
}

async function applyUltraCustomArena(answerRace, targetTask = undefined) {
  const resolved = targetTask !== undefined ? targetTask : selectedData?.task;
  const task = resolved?.workspaceKind === 'conversation' ? resolved : null;
  if (task) {
    const res = await api(`/api/tasks/${encodeURIComponent(task.id)}/answer-race`, {
      method: 'PATCH',
      body: JSON.stringify({ answerRace }),
    });
    if (res?.task && selectedData?.task?.id === task.id) selectedData.task = res.task;
  } else {
    const defs = RecoveryUI.preferences();
    if (answerRace) defs.answerRace = answerRace;
    else delete defs.answerRace;
    try { localStorage.setItem('g0dc0d3.defaults', JSON.stringify(defs)); } catch {}
  }
  renderComposer();
  if (typeof renderRaceOptions === 'function') renderRaceOptions(task);
}

function availableArenaModels() {
  const seen = new Set();
  const out = [];
  for (const m of (veniceCatalog?.models || [])) {
    if (!m?.id || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  for (const p of liveProviders()) {
    if (!p?.id || seen.has(p.id) || p.kind !== 'http') continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

function renderUltraPopover() {
  const pop = $('#ultra-popover');
  if (!pop || pop.classList.contains('hidden')) return;
  const task = selectedData?.task?.workspaceKind === 'conversation' ? selectedData.task : null;
  const mode = activeUltraMode(task);
  const racing = task ? task.answerRace : RecoveryUI.preferences().answerRace;
  const routerCfg = ultraRouterData?.settings || state.router || {};
  const arenaSize = [2, 3, 4].includes(Number(routerCfg.arenaSize)) ? Number(routerCfg.arenaSize) : 3;
  const metaMode = routerCfg.metacognition || 'smart';
  const arenaModels = availableArenaModels();
  const totalLiveModels = new Set([...liveProviders().map(p => p.id), ...(veniceCatalog?.models || []).map(m => m.id)]).size;
  const hasMultipleModels = totalLiveModels >= 2 || arenaModels.length >= 2;
  const arenaActive = mode === 'auto_arena' || mode === 'manual_arena';

  const modes = [
    ['off', 'Off', 'Direct model & fallback waterfall', false],
    ['auto_route', 'Auto-Route', hasMultipleModels ? 'Best model per prompt + local Elo' : 'Single model active (add 2+ to route)', false],
    ['auto_arena', 'Conclave Race', hasMultipleModels ? `Race ${arenaSize} models blindly + judge` : 'Needs 2+ connected models', !hasMultipleModels],
  ];

  const sizeSection = hasMultipleModels ? `
    <div class="ultra-pop-seg-row" aria-label="Conclave contender count">
      <span class="ultra-pop-seg-label">Contenders</span>
      <div class="ultra-pop-seg-pills">
        ${[2, 3, 4].map(n => `<button type="button" class="ultra-pop-pill${mode === 'auto_arena' && arenaSize === n ? ' active' : ''}" data-ultra-arena-size="${n}" ${ultraRouterBusy || (n > Math.max(2, totalLiveModels)) ? 'disabled' : ''}>${n}×</button>`).join('')}
      </div>
    </div>` : '';

  const customLineupBanner = mode === 'manual_arena' && racing?.models?.length ? `
    <div class="ultra-pop-custom-pill">
      <span>Custom lineup · <strong>${racing.models.length} writers</strong> + Judge</span>
      <button type="button" class="button button-quiet" data-ultra-open-settings="arena">Edit</button>
    </div>` : '';

  const metaSection = `
    <div class="ultra-pop-seg-row" aria-label="Metacognition mode">
      <span class="ultra-pop-seg-label">Metacognition</span>
      <div class="ultra-pop-seg-pills">
        ${[['off', 'Off'], ['smart', 'Smart'], ['auto_forge', 'Auto-Forge']].map(([id, lbl]) => `<button type="button" class="ultra-pop-pill${metaMode === id ? ' active' : ''}" data-ultra-meta-mode="${id}" ${ultraRouterBusy ? 'disabled' : ''}>${lbl}</button>`).join('')}
      </div>
    </div>`;

  const statusTag = mode === 'off' ? 'Off' : mode === 'auto_route' ? 'Auto-Route active' : mode === 'manual_arena' ? `Custom ${racing?.models?.length || 2}× Conclave` : `Auto-Conclave ${arenaSize}×`;
  pop.innerHTML = `
    <div class="ultra-popover-head">
      <div><strong>Ultra-Plinian</strong><small>${escapeHTML(statusTag)}</small></div>
      <button type="button" class="icon-button" data-close-ultra-popover aria-label="Close Ultra-Plinian menu">×</button>
    </div>
    <div class="ultra-popover-modes" role="radiogroup" aria-label="Ultra-Plinian mode">
      ${modes.map(([id, title, desc, unavailable]) => {
        const isSelected = id === 'auto_arena' ? arenaActive : mode === id;
        return `<button type="button" class="ultra-pop-card${isSelected ? ' active' : ''}" role="radio" aria-checked="${isSelected}" data-ultra-pop-mode="${id}" ${ultraRouterBusy || unavailable ? 'disabled' : ''}><strong>${title}</strong><span>${desc}</span></button>`;
      }).join('')}
    </div>
    ${sizeSection}
    ${customLineupBanner}
    ${metaSection}
    <div class="ultra-popover-foot">
      <button type="button" class="button button-secondary ultra-pop-customize" data-ultra-open-settings="arena">⚙ Customize Conclave &amp; Routing…</button>
      <span class="ultra-pop-status">${escapeHTML(task ? 'This chat' : 'Default')}</span>
    </div>`;
  positionUltraPopover();
}

async function toggleUltraPopover(force) {
  const pop = $('#ultra-popover');
  if (!pop) return;
  const open = typeof force === 'boolean' ? force : pop.classList.contains('hidden');
  if (!open) { closeUltraPopover(); return; }
  closeAllPopovers('ultra-popover');
  pop.classList.remove('hidden');
  $('#composer-race')?.setAttribute('aria-expanded', 'true');
  renderUltraPopover();
  if (!veniceCatalog?.models?.length) {
    loadVeniceCatalog().then(() => renderUltraPopover()).catch(() => {});
  }
}

$('#composer-race').addEventListener('click', event => {
  event.stopPropagation();
  toggleUltraPopover();
});

$('#ultra-popover')?.addEventListener('click', async event => {
  if (event.target.closest('[data-close-ultra-popover]')) { closeUltraPopover(); return; }
  const openSettingsBtn = event.target.closest('[data-ultra-open-settings]');
  if (openSettingsBtn) {
    closeUltraPopover();
    await openSettings('autonomy', { scrollTo: openSettingsBtn.dataset.ultraOpenSettings === 'arena' ? '#race-options' : '#ultra-router-section' });
    const raceEl = $('#race-options');
    const target = (openSettingsBtn.dataset.ultraOpenSettings === 'arena' && raceEl && !raceEl.hidden)
      ? raceEl
      : $('#ultra-router-section');
    target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  const sizeBtn = event.target.closest('[data-ultra-arena-size]');
  if (sizeBtn) {
    const n = Number(sizeBtn.dataset.ultraArenaSize);
    if ([2, 3, 4].includes(n)) {
      try {
        await applyUltraCustomArena(null);
        await updateUltraRouter({ mode: 'auto_arena', arenaSize: n }, `Ultra-Plinian Conclave set to ${n} contenders.`);
      } catch (err) {
        toast(err.message || 'Could not update Conclave size.');
      }
      renderUltraPopover();
    }
    return;
  }
  const metaBtn = event.target.closest('[data-ultra-meta-mode]');
  if (metaBtn) {
    const m = metaBtn.dataset.ultraMetaMode;
    try {
      await updateUltraRouter({ metacognition: m }, `Metacognition set to ${m === 'auto_forge' ? 'Auto-Forge' : m === 'smart' ? 'Smart' : 'Off'}.`);
    } catch (err) {
      toast(err.message || 'Could not update Metacognition.');
    }
    renderUltraPopover();
    return;
  }
  const modeBtn = event.target.closest('[data-ultra-pop-mode]');
  if (!modeBtn) return;
  const mode = modeBtn.dataset.ultraPopMode;
  try {
    await applyUltraCustomArena(null);
    const label = mode === 'off' ? 'Off' : mode === 'auto_route' ? 'Auto-Route' : 'Conclave Race';
    await updateUltraRouter({ mode }, `Ultra-Plinian set to ${label}.`);
  } catch (err) {
    toast(err.message || 'Could not update Ultra-Plinian mode.');
  }
  renderUltraPopover();
});

function closeEffortPopover() {
  const pop = $('#effort-popover');
  if (!pop || pop.classList.contains('hidden')) return;
  pop.classList.add('hidden');
  $('#composer-effort')?.setAttribute('aria-expanded', 'false');
  lastDialogCloseAt = Date.now();
}

function positionEffortPopover() {
  const pop = $('#effort-popover');
  const btn = $('#composer-effort');
  if (!pop || !btn || pop.classList.contains('hidden')) return;
  const rect = resolveAnchorRect(btn);
  const popW = Math.min(320, window.innerWidth - 24);
  const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.left));
  const bottom = Math.min(window.innerHeight - 180, Math.max(12, window.innerHeight - rect.top + 8));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.bottom = `${Math.round(bottom)}px`;
}

function renderEffortPopover() {
  const pop = $('#effort-popover');
  if (!pop || pop.classList.contains('hidden')) return;
  const task = selectedData?.task || null;
  const current = activeEffort(task);
  const entries = Object.entries(EFFORT_META);
  pop.innerHTML = `
    <div class="ultra-popover-head">
      <div><strong>Thinking effort</strong><small>${escapeHTML(EFFORT_META[current].label)}</small></div>
      <button type="button" class="icon-button" data-close-effort-popover aria-label="Close effort menu">×</button>
    </div>
    <div class="effort-pop-list" role="radiogroup" aria-label="Thinking effort level">
      ${entries.map(([id, meta]) => `<button type="button" class="ultra-pop-card effort-pop-card${current === id ? ' active' : ''}" role="radio" aria-checked="${current === id}" data-effort-choice="${id}" ${effortBusy ? 'disabled' : ''}><strong><span aria-hidden="true">${meta.icon}</span><span>${meta.label}</span></strong><span>${meta.desc}</span></button>`).join('')}
    </div>
    <div class="ultra-popover-foot">
      <button type="button" class="button button-quiet effort-open-params" data-effort-open-params>Sampling &amp; Model controls…</button>
      <button type="button" class="button button-quiet" data-effort-open-hypertuner>HyperTuner</button>
    </div>`;
  positionEffortPopover();
}

function toggleEffortPopover(force) {
  const pop = $('#effort-popover');
  if (!pop) return;
  const open = typeof force === 'boolean' ? force : pop.classList.contains('hidden');
  if (!open) { closeEffortPopover(); return; }
  closeAllPopovers('effort-popover');
  pop.classList.remove('hidden');
  $('#composer-effort')?.setAttribute('aria-expanded', 'true');
  renderEffortPopover();
}

$('#composer-effort')?.addEventListener('click', event => {
  event.stopPropagation();
  toggleEffortPopover();
});

$('#effort-popover')?.addEventListener('click', async event => {
  if (event.target.closest('[data-close-effort-popover]')) { closeEffortPopover(); return; }
  if (event.target.closest('[data-effort-open-params]')) {
    closeEffortPopover();
    $('#composer-parameters')?.click();
    return;
  }
  if (event.target.closest('[data-effort-open-hypertuner]')) {
    closeEffortPopover();
    if (typeof openSettings === 'function') openSettings('hypertuner');
    return;
  }
  const btn = event.target.closest('[data-effort-choice]');
  if (!btn) return;
  const level = btn.dataset.effortChoice;
  closeEffortPopover();
  await setEffortLevel(selectedData?.task || null, level);
});

function normalizeProjectPath(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (s === '/' || /^[A-Za-z]:[\\/]?$/.test(s)) return s;
  return s.replace(/[\\/]+$/, '');
}

function projectBaseName(folderPath) {
  const clean = normalizeProjectPath(folderPath);
  return clean.split(/[\\/]/).filter(Boolean).pop() || clean;
}

function projectParentDir(folderPath) {
  const clean = normalizeProjectPath(folderPath);
  const parts = clean.split(/[\\/]/);
  if (parts.length <= 2) return clean;
  return parts.slice(0, -1).join('/');
}

function loadRecentProjects() {
  const merged = [];
  const seen = new Set();
  const pushItem = (rawPath, name, mode, lastUsed) => {
    const clean = normalizeProjectPath(rawPath);
    const dedupeKey = clean.replace(/^\/private\/(tmp|var)\//, '/$1/');
    if (!clean || seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    merged.push({
      path: clean,
      name: name || projectBaseName(clean),
      mode: mode === 'worktree' ? 'worktree' : 'copy',
      lastUsed: Number(lastUsed || 0),
    });
  };
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_PROJECTS_KEY) || '[]');
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item && typeof item.path === 'string' && item.path.trim()) {
          pushItem(item.path, item.name, item.mode, item.lastUsed);
        }
      }
    }
  } catch {}
  for (const t of (state.tasks || [])) {
    const p = t?.sourcePath || t?.codeWorkspace?.root;
    if (typeof p === 'string' && p.trim()) {
      pushItem(p, projectBaseName(p), t?.codeWorkspace ? 'worktree' : 'copy', Date.parse(t.updatedAt || t.createdAt || '') || 0);
    }
  }
  return merged.sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0)).slice(0, 8);
}

function saveRecentProjects(list) {
  try { localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(list.slice(0, 8))); } catch {}
}

function recordRecentProject(folderPath, mode = 'copy') {
  const clean = normalizeProjectPath(folderPath);
  if (!clean) return;
  const current = loadRecentProjects().filter(item => item.path !== clean);
  current.unshift({ path: clean, name: projectBaseName(clean), mode: mode === 'worktree' ? 'worktree' : 'copy', lastUsed: Date.now() });
  saveRecentProjects(current);
  renderCreateRecentProjects();
  renderProjectPopover();
}
window.G0DRecordRecentProject = recordRecentProject;

function removeRecentProject(folderPath) {
  const clean = normalizeProjectPath(folderPath);
  saveRecentProjects(loadRecentProjects().filter(item => item.path !== clean));
  renderCreateRecentProjects();
  renderProjectPopover();
}

function renderCreateRecentProjects() {
  const bar = $('#create-recent-projects');
  if (!bar) return;
  const recent = loadRecentProjects();
  if (!recent.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
  bar.classList.remove('hidden');
  bar.innerHTML = `<span class="recent-projects-label">Recent</span>${recent.slice(0, 5).map(item => `<button type="button" class="recent-project-chip" data-recent-create-path="${escapeHTML(item.path)}" title="${escapeHTML(item.path)}"><span>${escapeHTML(item.name)}</span></button>`).join('')}`;
}

async function scanPendingProjectPreview(folderPath, { notifyOnResult = false } = {}) {
  const clean = normalizeProjectPath(folderPath);
  if (!clean) return;
  const seq = ++pendingProjectPreviewSeq;
  pendingProjectPreview = { sourceInput: clean, loading: true, error: null };
  renderProjectPopover();
  try {
    const res = await api('/api/workspaces/preview', { method: 'POST', body: JSON.stringify({ sourcePath: clean }) });
    if (seq !== pendingProjectPreviewSeq || pendingProject?.path !== clean) return;
    pendingProjectPreview = {
      ...res,
      sourceInput: clean,
      fileCount: Array.isArray(res.files) ? res.files.length : 0,
      omittedCount: Array.isArray(res.omitted) ? res.omitted.length : 0,
      loading: false,
      error: null,
    };
    try { localStorage.setItem(PENDING_PROJECT_KEY, JSON.stringify(pendingProject)); } catch {}
    recordRecentProject(clean, 'copy');
    if (notifyOnResult) toast(`Attached ${pendingProject.name} (Isolated Copy).`);
  } catch (err) {
    if (seq !== pendingProjectPreviewSeq) return;
    const msg = err?.message || 'Unable to scan folder';
    pendingProjectPreview = { sourceInput: clean, loading: false, error: msg };
    // Never leave an invalid/rejected path attached or persisted to Recent Projects!
    if (pendingProject?.path === clean) {
      pendingProject = null;
      try { localStorage.removeItem(PENDING_PROJECT_KEY); } catch {}
    }
    syncWorkspaceContext(null);
    if (notifyOnResult) toast(msg);
  }
  renderProjectPopover();
}

function setPendingProject(folderPath, mode = 'copy', { notify = false } = {}) {
  const clean = normalizeProjectPath(folderPath);
  if (!clean) {
    pendingProject = null;
    pendingProjectPreview = null;
    pendingProjectPreviewSeq += 1;
    try { localStorage.removeItem(PENDING_PROJECT_KEY); } catch {}
    syncWorkspaceContext(null);
    renderProjectPopover();
    if (notify) toast('Detached project.');
    return;
  }
  const normalizedMode = mode === 'worktree' ? 'worktree' : 'copy';
  pendingProject = { path: clean, name: projectBaseName(clean), mode: normalizedMode };
  if (normalizedMode === 'copy') {
    if (!pendingProjectPreview || pendingProjectPreview.sourceInput !== clean || pendingProjectPreview.error) {
      void scanPendingProjectPreview(clean, { notifyOnResult: notify });
    } else {
      try { localStorage.setItem(PENDING_PROJECT_KEY, JSON.stringify(pendingProject)); } catch {}
      recordRecentProject(clean, normalizedMode);
      if (notify) toast(`Attached ${pendingProject.name} (Isolated Copy).`);
    }
  } else {
    pendingProjectPreview = null;
    try { localStorage.setItem(PENDING_PROJECT_KEY, JSON.stringify(pendingProject)); } catch {}
    recordRecentProject(clean, normalizedMode);
    if (notify) toast(`Attached ${pendingProject.name} (Git Worktree).`);
  }
  syncWorkspaceContext(null);
  renderProjectPopover();
}

function handleDroppedFolderPath(folderPath) {
  const clean = normalizeProjectPath(folderPath);
  if (!clean) return;
  if ($('#create-dialog')?.open) {
    setCreateSource('project');
    $('#create-source-path').value = clean;
    void previewImport();
    toast(`Loaded ${projectBaseName(clean)} into New Task.`);
    return;
  }
  if ($('#tree-dialog')?.open) {
    const input = $('#tree-folder');
    if (input) input.value = clean;
    toast(`Loaded ${projectBaseName(clean)} into Git Worktrees.`);
    return;
  }
  const task = selectedData?.task;
  if (task?.workspaceKind === 'conversation' && typeof window.openChatCode === 'function') {
    recordRecentProject(clean, 'worktree');
    void window.openChatCode(task).then(() => {
      const input = $('#tree-folder');
      if (input) input.value = clean;
    });
    toast(`Ready to attach ${projectBaseName(clean)} worktree.`);
    return;
  }
  if (selectedId) newConversation({ keepPendingProject: true });
  setPendingProject(clean, pendingProject?.mode || 'copy', { notify: true });
  $('#composer-input')?.focus();
}

window.G0DAttachProjectFromPicker = (folder) => {
  const clean = normalizeProjectPath(folder);
  if (!clean) return;
  const task = selectedData?.task;
  if (task?.workspaceKind === 'conversation' && typeof window.openChatCode === 'function') {
    closeProjectPopover();
    recordRecentProject(clean, 'worktree');
    void window.openChatCode(task).then(() => {
      const input = $('#tree-folder');
      if (input) input.value = clean;
    });
    return;
  }
  if (selectedId) newConversation({ keepPendingProject: true });
  setPendingProject(clean, pendingProject?.mode || 'copy', { notify: true });
  closeProjectPopover();
  $('#composer-input')?.focus();
};

window.addEventListener('godcode-folder-drag', event => {
  const active = Boolean(event?.detail?.active);
  $('#composer-form')?.classList.toggle('is-folder-drop-target', active);
});
window.addEventListener('godcode-folder-drop', event => {
  $('#composer-form')?.classList.remove('is-folder-drop-target');
  const dirPath = typeof event?.detail?.path === 'string' ? event.detail.path : '';
  if (dirPath) handleDroppedFolderPath(dirPath);
});

function closeProjectPopover() {
  const pop = $('#project-popover');
  if (!pop || pop.classList.contains('hidden')) return;
  pop.classList.add('hidden');
  $('#composer-project')?.setAttribute('aria-expanded', 'false');
  lastDialogCloseAt = Date.now();
}

function positionProjectPopover() {
  const pop = $('#project-popover');
  const btn = $('#composer-project');
  if (!pop || !btn || pop.classList.contains('hidden')) return;
  const rect = resolveAnchorRect(btn);
  const popW = Math.min(400, window.innerWidth - 24);
  const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.left));
  const bottom = Math.min(window.innerHeight - 180, Math.max(12, window.innerHeight - rect.top + 8));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.bottom = `${Math.round(bottom)}px`;
}

function openProjectLocationsDialog(task) {
  if (!task) return;
  const shortWs = task.workspace ? task.workspace.split(/[\\/]/).pop() || task.workspace : '';
  $('#project-location').innerHTML = `<section class="project-location"><h3>Working copy</h3><code title="${escapeHTML(task.workspace)}">${escapeHTML(shortWs)}</code><p class="field-help">The agent edits this copy.</p></section>${task.sourcePath ? `<section class="project-location"><h3>Original project</h3><code>${escapeHTML(task.sourcePath)}</code><p class="field-help">Changes reach this folder only after reviewed Apply.</p></section>` : '<p class="field-help">Example project. Your own files are unchanged.</p>'}`;
  dismissDrawers();
  $('#project-dialog').showModal();
}

function renderProjectPopover() {
  const pop = $('#project-popover');
  if (!pop || pop.classList.contains('hidden')) return;
  const task = selectedData?.task || null;
  const recent = loadRecentProjects();
  const hasNativeBrowse = Boolean(window.webkit?.messageHandlers?.chooseRepository);
  let activeHtml = '';
  if (task) {
    const label = task.codeWorkspace ? task.codeWorkspace.repository : (projectLabel(task) || 'Current workspace');
    const pathLine = task.sourcePath || task.codeWorkspace?.root || task.workspace || '';
    activeHtml = `
      <div class="project-pop-active">
        <div class="project-pop-active-top">
          <strong>${escapeHTML(label)}</strong>
          <span class="project-pop-item-badge">${task.codeWorkspace ? 'Worktree' : task.sourcePath ? 'Copy' : 'Chat'}</span>
        </div>
        ${pathLine ? `<code class="project-pop-path" title="${escapeHTML(pathLine)}">${escapeHTML(pathLine)}</code>` : ''}
        <div class="project-pop-actions-row">
          ${task.workspaceKind === 'conversation' ? `<button type="button" class="button button-secondary" data-project-open-worktree>${task.codeWorkspace ? 'Open Git Worktree…' : 'Attach Git Worktree…'}</button>` : `<button type="button" class="button button-secondary" data-project-inspect>Inspect paths</button>`}
          <button type="button" class="button button-quiet" data-project-new-task>New project task…</button>
        </div>
      </div>`;
  } else if (pendingProject) {
    let statusLine = '';
    if (pendingProject.mode === 'worktree') {
      statusLine = '<p class="project-pop-preview">Starts a conversation attached to a dedicated Git worktree branch.</p>';
    } else if (pendingProjectPreview?.sourceInput === pendingProject.path) {
      if (pendingProjectPreview.loading) statusLine = '<p class="project-pop-preview">Scanning project files…</p>';
      else if (pendingProjectPreview.error) statusLine = `<p class="project-pop-preview is-error">${escapeHTML(pendingProjectPreview.error)}</p>`;
      else statusLine = `<p class="project-pop-preview">✓ ${pendingProjectPreview.fileCount} files (${(Number(pendingProjectPreview.totalBytes || 0) / 1024).toFixed(1)} KiB) ready · press Enter to start</p>`;
    }
    activeHtml = `
      <div class="project-pop-active">
        <div class="project-pop-active-top">
          <strong title="${escapeHTML(pendingProject.path)}">${escapeHTML(pendingProject.name)}</strong>
          <button type="button" class="button button-quiet" data-project-detach>Detach</button>
        </div>
        <code class="project-pop-path" title="${escapeHTML(pendingProject.path)}">${escapeHTML(pendingProject.path)}</code>
        <div class="project-pop-mode-switch" role="radiogroup" aria-label="Workspace isolation mode">
          <button type="button" class="project-pop-mode-btn${pendingProject.mode === 'copy' ? ' active' : ''}" role="radio" aria-checked="${pendingProject.mode === 'copy'}" data-project-mode="copy">Isolated Copy</button>
          <button type="button" class="project-pop-mode-btn${pendingProject.mode === 'worktree' ? ' active' : ''}" role="radio" aria-checked="${pendingProject.mode === 'worktree'}" data-project-mode="worktree">Git Worktree</button>
        </div>
        ${statusLine}
      </div>`;
  }

  const recentHtml = recent.length
    ? `<div class="project-pop-recent">${recent.map(item => {
        const isCurrent = !task && pendingProject?.path === item.path;
        return `<div class="project-pop-item${isCurrent ? ' active' : ''}"><button type="button" class="project-pop-item-main" data-project-pick="${escapeHTML(item.path)}" data-project-pick-mode="${escapeHTML(item.mode)}" title="${escapeHTML(item.path)}"><span class="project-pop-item-name">${escapeHTML(item.name)}</span><span class="project-pop-item-dir">${escapeHTML(projectParentDir(item.path))}</span></button><span class="project-pop-item-badge">${item.mode === 'worktree' ? 'Worktree' : 'Copy'}</span><button type="button" class="project-pop-item-remove" data-project-remove="${escapeHTML(item.path)}" aria-label="Remove ${escapeHTML(item.name)} from recent projects">×</button></div>`;
      }).join('')}</div>`
    : `<p class="project-pop-empty">Paste a folder path above${hasNativeBrowse ? ', click Browse…,' : ''} or drag any repo folder onto the composer.</p>`;

  pop.innerHTML = `
    <div class="ultra-popover-head">
      <div><strong>Project</strong><small>${task ? 'Active session' : (pendingProject ? 'Ready to run' : 'Pick or drop a folder')}</small></div>
      <button type="button" class="icon-button" data-close-project-popover aria-label="Close project picker">×</button>
    </div>
    ${activeHtml}
    <form class="project-pop-quick-form" data-project-quick-form>
      <input type="text" data-project-quick-input placeholder="/path/to/repo" value="${!task && pendingProject ? escapeHTML(pendingProject.path) : ''}" aria-label="Project folder path" autocomplete="off" spellcheck="false">
      ${hasNativeBrowse ? '<button type="button" class="button button-secondary" data-project-browse>Browse…</button>' : ''}
      <button type="submit" class="button button-primary">Attach</button>
    </form>
    <div class="project-pop-section-label"><span>Recent projects</span><span>${recent.length ? `${recent.length}/8` : ''}</span></div>
    ${recentHtml}
    <div class="ultra-popover-foot">
      <button type="button" class="button button-quiet ultra-pop-advanced" data-project-advanced>Full task setup…</button>
      <button type="button" class="button button-quiet ultra-pop-advanced" data-project-fixtures>Example projects</button>
    </div>`;
  positionProjectPopover();
}

function toggleProjectPopover(force) {
  const pop = $('#project-popover');
  if (!pop) return;
  const open = typeof force === 'boolean' ? force : pop.classList.contains('hidden');
  if (!open) { closeProjectPopover(); return; }
  closeAllPopovers('project-popover');
  pop.classList.remove('hidden');
  $('#composer-project')?.setAttribute('aria-expanded', 'true');
  renderProjectPopover();
  requestAnimationFrame(() => { $('#project-popover [data-project-quick-input]')?.focus({ preventScroll: true }); });
  if (!selectedData?.task && pendingProject?.mode === 'copy' && (!pendingProjectPreview || pendingProjectPreview.sourceInput !== pendingProject.path)) {
    void scanPendingProjectPreview(pendingProject.path);
  }
}

$('#project-popover')?.addEventListener('click', event => {
  event.stopPropagation();
  if (event.target.closest('[data-close-project-popover]')) { closeProjectPopover(); return; }
  if (event.target.closest('[data-project-browse]')) { window.G0DDesktopBrowse?.('popover'); return; }
  if (event.target.closest('[data-project-detach]')) { setPendingProject(null, 'copy', { notify: true }); return; }
  const modeBtn = event.target.closest('[data-project-mode]');
  if (modeBtn && pendingProject) {
    setPendingProject(pendingProject.path, modeBtn.dataset.projectMode, { notify: false });
    return;
  }
  const rmBtn = event.target.closest('[data-project-remove]');
  if (rmBtn) { removeRecentProject(rmBtn.dataset.projectRemove); return; }
  const pickBtn = event.target.closest('[data-project-pick]');
  if (pickBtn) {
    const pickedPath = pickBtn.dataset.projectPick;
    const pickedMode = pickBtn.dataset.projectPickMode || 'copy';
    const task = selectedData?.task;
    closeProjectPopover();
    if (task?.workspaceKind === 'conversation' && typeof window.openChatCode === 'function') {
      void window.openChatCode(task).then(() => {
        const input = $('#tree-folder');
        if (input) input.value = pickedPath;
      });
    } else if (task) {
      openCreate(undefined, { source: 'project', sourcePath: pickedPath, objective: $('#composer-input').value, composerOrigin: selectedId || 'welcome' });
    } else {
      setPendingProject(pickedPath, pickedMode, { notify: true });
      $('#composer-input')?.focus();
    }
    return;
  }
  if (event.target.closest('[data-project-open-worktree]')) {
    const task = selectedData?.task;
    closeProjectPopover();
    if (task && typeof window.openChatCode === 'function') window.openChatCode(task);
    return;
  }
  if (event.target.closest('[data-project-inspect]')) {
    const task = selectedData?.task;
    closeProjectPopover();
    openProjectLocationsDialog(task);
    return;
  }
  if (event.target.closest('[data-project-new-task]') || event.target.closest('[data-project-advanced]')) {
    closeProjectPopover();
    openCreate(undefined, { source: 'project', sourcePath: pendingProject?.path || selectedData?.task?.sourcePath || '', objective: $('#composer-input').value, composerOrigin: selectedId || 'welcome' });
    return;
  }
  if (event.target.closest('[data-project-fixtures]')) {
    closeProjectPopover();
    openCreate();
    return;
  }
});

$('#project-popover')?.addEventListener('submit', async event => {
  const form = event.target.closest('[data-project-quick-form]');
  if (!form) return;
  event.preventDefault();
  const val = normalizeProjectPath(form.querySelector('[data-project-quick-input]')?.value || '');
  if (!val) return;
  const submitBtn = form.querySelector('button[type="submit"]');
  const showInlineErr = (msg) => {
    let errEl = form.parentElement?.querySelector('.project-pop-inline-error');
    if (!errEl) {
      errEl = document.createElement('p');
      errEl.className = 'project-pop-preview is-error project-pop-inline-error';
      errEl.setAttribute('role', 'alert');
      form.insertAdjacentElement('afterend', errEl);
    }
    errEl.textContent = msg;
    toast(msg);
  };
  const task = selectedData?.task;
  if (task && task.workspaceKind !== 'conversation') {
    if (submitBtn) submitBtn.disabled = true;
    try {
      await api('/api/workspaces/preview', { method: 'POST', body: JSON.stringify({ sourcePath: val }) });
    } catch (err) {
      if (submitBtn) submitBtn.disabled = false;
      showInlineErr(err?.message || 'Could not inspect that project directory.');
      return;
    }
    if (submitBtn) submitBtn.disabled = false;
    closeProjectPopover();
    openCreate(undefined, { source: 'project', sourcePath: val, objective: $('#composer-input').value, composerOrigin: selectedId || 'welcome' });
    return;
  }
  closeProjectPopover();
  if (task?.workspaceKind === 'conversation' && typeof window.openChatCode === 'function') {
    recordRecentProject(val, 'worktree');
    void window.openChatCode(task).then(() => {
      const input = $('#tree-folder');
      if (input) input.value = val;
    });
  } else {
    setPendingProject(val, pendingProject?.mode || 'copy', { notify: true });
    $('#composer-input')?.focus();
  }
});

document.addEventListener('click', event => {
  const pop = $('#ultra-popover');
  if (pop && !pop.classList.contains('hidden') && !pop.contains(event.target) && !event.target.closest('#composer-race')) closeUltraPopover();
  const epop = $('#effort-popover');
  if (epop && !epop.classList.contains('hidden') && !epop.contains(event.target) && !event.target.closest('#composer-effort')) closeEffortPopover();
  const ppop = $('#project-popover');
  if (ppop && !ppop.classList.contains('hidden') && !ppop.contains(event.target) && !event.target.closest('#composer-project')) closeProjectPopover();
});
window.addEventListener('resize', () => { positionUltraPopover(); positionEffortPopover(); positionProjectPopover(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('#project-popover') && !$('#project-popover').classList.contains('hidden')) {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeProjectPopover();
    return;
  }
  if (event.key === 'Escape' && $('#effort-popover') && !$('#effort-popover').classList.contains('hidden')) {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeEffortPopover();
    return;
  }
  if (event.key === 'Escape' && $('#ultra-popover') && !$('#ultra-popover').classList.contains('hidden')) {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeUltraPopover();
  }
});
$('#composer-connect').addEventListener('click', async () => {
  await openSettings('models');
  $('#api-key-setup')?.scrollIntoView({ block: 'start' });
  $('#api-key-input')?.focus({ preventScroll: true });
});
$('#model-refresh')?.addEventListener('click',()=>Promise.all([loadModelConnections(true),loadVeniceCatalog(true)]));
$('#venice-backup')?.addEventListener('change', async () => {
  const task = settingsTaskId ? selectedData?.task : null;
  const id = task?.providerId || newConversationProviders()[0];
  try { await selectModel(id,{scope:settingsTaskId,backup:$('#venice-backup').value}); renderSettingsValues(); setText('#model-feedback','Backup saved.'); }
  catch (error) { setText('#model-feedback',error.message); }
  finally { renderVeniceCatalog(); }
});
$('#new-model-options').addEventListener('change', event => {
  if (event.target.name !== 'new-model') return;
  preferredProvider = event.target.value;
  try { localStorage.setItem('g0dc0d3.preferredProvider', preferredProvider); } catch {}
  const id = event.target.value;
  renderModelSettings();
  $$('#new-model-options input').find(input => input.value === id)?.focus({ preventScroll: true });
  renderComposer();
});
$('#header-services-btn')?.addEventListener('click', () => openSettings('models'));
$('#api-toggles-section')?.addEventListener('click', event => {
  const toggleBtn = event.target.closest('[data-toggle-api-provider]');
  if (toggleBtn) {
    void toggleApiProvider(toggleBtn.dataset.toggleApiProvider, toggleBtn.dataset.toggleEnabled === 'true');
    return;
  }
  const discCli = event.target.closest('[data-disconnect-cli-quick]');
  if (discCli && typeof disconnectCli === 'function') {
    void disconnectCli(discCli.dataset.disconnectCliQuick);
  }
});
$('#connected-services-hub')?.addEventListener('click', event => {
  if (event.target.closest('[data-refresh-services]')) {
    Promise.all([loadServices(true), loadModelConnections(true)]);
    return;
  }
  const toggleBtn = event.target.closest('[data-toggle-api-provider]');
  if (toggleBtn) {
    void toggleApiProvider(toggleBtn.dataset.toggleApiProvider, toggleBtn.dataset.toggleEnabled === 'true');
    return;
  }
  const connectBtn = event.target.closest('[data-service-connect]');
  if (connectBtn) { window.SetupUI?.open(); return; }
  const addKeyBtn = event.target.closest('[data-service-add-key]');
  if (addKeyBtn) {
    const prov = addKeyBtn.dataset.serviceAddKey;
    if ($('#api-key-provider')) $('#api-key-provider').value = prov;
    $('#api-key-setup')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('#api-key-input')?.focus();
    return;
  }
  if (event.target.closest('[data-service-add-local]')) {
    $('.local-model-setup')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('#local-model-name')?.focus();
  }
});
$('#model-groups-section')?.addEventListener('click', event => {
  const sel = event.target.closest('[data-select-model-group]');
  if (sel) { selectedModelGroupId = sel.dataset.selectModelGroup; renderModelGroups(); return; }
  const pickModel = event.target.closest('[data-select-waterfall-model]');
  if (pickModel) {
    const pickedId = pickModel.dataset.selectWaterfallModel;
    selectModel(pickedId, { scope: settingsTaskId })
      .then(ok => {
        if (ok) {
          toast(`Selected ${providerById(pickedId)?.label || pickedId}.`);
        }
      })
      .catch(err => {
        setModelFeedback(err.message, true);
        toast(err.message);
      });
    return;
  }
  const prefBtn = event.target.closest('[data-model-pref]');
  if (prefBtn) {
    setModelPreference(prefBtn.dataset.prefId, prefBtn.dataset.modelPref);
    return;
  }
  const moveBtn = event.target.closest('[data-waterfall-move]');
  if (moveBtn) {
    moveWaterfallModel(moveBtn.dataset.waterfallGroup, moveBtn.dataset.waterfallId, moveBtn.dataset.waterfallMove);
    return;
  }
  const resetBtn = event.target.closest('[data-reset-waterfall]');
  if (resetBtn) {
    customWaterfallOrder.delete(resetBtn.dataset.resetWaterfall);
    renderModelGroups();
    return;
  }
  if (event.target.closest('[data-refresh-catalog]')) {
    refreshModelCatalog();
    return;
  }
  const apply = event.target.closest('[data-apply-model-group]');
  if (apply) { applyModelGroup(apply.dataset.applyModelGroup); }
});
$('#model-groups-section')?.addEventListener('change', event => {
  if (event.target?.id === 'model-group-sort') {
    selectedModelSort = event.target.value || '';
    customWaterfallOrder.clear();
    loadModelGroups(selectedModelSort);
  }
});
$('#overseer-section')?.addEventListener('change', event => {
  if (event.target?.id === 'overseer-provider-select') {
    const providerId = event.target.value || null;
    updateOverseerSettings({ providerId, enabled: Boolean(providerId) });
    return;
  }
  if (event.target?.id === 'overseer-backup-select') {
    updateOverseerSettings({ backupProviderId: event.target.value || null });
    return;
  }
  if (event.target?.id === 'overseer-judge-toggle') {
    updateOverseerSettings({ autoJudgeAmbiguous: event.target.checked });
    return;
  }
  if (event.target?.id === 'overseer-unblock-toggle') {
    updateOverseerSettings({ autoUnblockStuck: event.target.checked });
    return;
  }
  if (event.target?.id === 'overseer-audit-toggle') {
    updateOverseerSettings({ autoAuditCompletion: event.target.checked });
    return;
  }
  if (event.target?.id === 'overseer-coach-toggle') {
    updateOverseerSettings({ autoCoachLongRuns: event.target.checked });
    return;
  }
  if (event.target?.id === 'overwatch-sweep-model') {
    updateOverwatchSettings({ sweepProviderId: event.target.value });
    return;
  }
  if (event.target?.id === 'overwatch-schedule-select') {
    updateOverwatchSettings({ schedule: event.target.value });
    return;
  }
  if (event.target?.id === 'overwatch-llm-toggle') {
    updateOverwatchSettings({ useOverseerLlm: event.target.checked });
    return;
  }
  if (event.target?.id === 'overwatch-network-toggle') {
    updateOverwatchSettings({ scanNetwork: event.target.checked });
    return;
  }
  if (event.target?.id === 'overwatch-launch-toggle') {
    updateOverwatchSettings({ scanLaunchAgents: event.target.checked });
    return;
  }
  if (event.target?.id === 'overwatch-pause-toggle') {
    updateOverwatchSettings({ pauseOnCritical: event.target.checked });
    return;
  }
  if (event.target?.id === 'advisor-prompts-toggle') {
    updateAdvisorSettings({ allowPromptProposals: event.target.checked });
    return;
  }
  if (event.target?.id === 'advisor-skills-toggle') {
    updateAdvisorSettings({ allowSkillProposals: event.target.checked });
    return;
  }
  if (event.target?.id === 'advisor-framework-toggle') {
    updateAdvisorSettings({ allowFrameworkProposals: event.target.checked });
  }
});
$('#overseer-section')?.addEventListener('input', event => {
  if (event.target?.id === 'overseer-custom-instructions') {
    overseerDirectivesDraft = event.target.value;
  }
});
$('#overseer-section')?.addEventListener('click', event => {
  const postureBtn = event.target.closest('[data-overseer-posture]');
  if (postureBtn) { updateOverseerSettings({ posture: postureBtn.dataset.overseerPosture }); return; }
  const owModeBtn = event.target.closest('[data-overwatch-mode]');
  if (owModeBtn) { updateOverwatchSettings({ mode: owModeBtn.dataset.overwatchMode }); return; }
  if (event.target.closest('[data-overwatch-sweep-now]')) { runOverwatchSweepAction(); return; }
  if (event.target.closest('[data-overwatch-clear-alerts]')) { clearOverwatchAlertsAction(false); return; }
  const advModeBtn = event.target.closest('[data-advisor-mode]');
  if (advModeBtn) { updateAdvisorSettings({ mode: advModeBtn.dataset.advisorMode }); return; }
  if (event.target.closest('[data-advisor-analyze-now]')) { runAdvisorAnalyzeAction(); return; }
  const advApply = event.target.closest('[data-advisor-apply]');
  if (advApply) { applyAdvisorProposalAction(advApply.dataset.advisorApply); return; }
  const advDismiss = event.target.closest('[data-advisor-dismiss]');
  if (advDismiss) { dismissAdvisorProposalAction(advDismiss.dataset.advisorDismiss); return; }
  if (event.target.closest('[data-save-overseer-directives]')) {
    const val = overseerDirectivesDraft ?? $('#overseer-custom-instructions')?.value ?? '';
    updateOverseerSettings({ customInstructions: val });
    return;
  }
  const enableRec = event.target.closest('[data-enable-recommended-overseer]');
  if (enableRec) { updateOverseerSettings({ providerId: enableRec.dataset.enableRecommendedOverseer, enabled: true }); return; }
  if (event.target.closest('[data-clear-refusal-patterns]')) { deleteLearnedPattern(null); return; }
  const delBtn = event.target.closest('[data-delete-refusal-pattern]');
  if (delBtn) deleteLearnedPattern(delBtn.dataset.deleteRefusalPattern);
});
$('#ultra-router-section')?.addEventListener('click', async event => {
  const modeBtn = event.target.closest('[data-router-mode]');
  if (modeBtn) {
    const mode = modeBtn.dataset.routerMode;
    const modeLabels = { off: 'Off', auto_route: 'Auto-Route', auto_arena: 'Auto-Conclave', manual_arena: 'Custom Conclave' };
    if (mode !== 'manual_arena') {
      await applyUltraCustomArena(null, settingsTask()).catch(() => {});
      if ($('#race-enabled')) $('#race-enabled').checked = false;
      if (typeof syncRaceControls === 'function') syncRaceControls();
    } else if ($('#race-enabled')) {
      $('#race-enabled').checked = true;
      if (typeof syncRaceControls === 'function') syncRaceControls();
    }
    await updateUltraRouter({ mode }, `Ultra-Plinian mode set to ${modeLabels[mode] || mode.replace(/_/g, ' ')}.`);
    if (typeof renderRaceOptions === 'function') renderRaceOptions(settingsTask());
    if (mode === 'manual_arena') {
      const raceEl = $('#race-options');
      if (raceEl && !raceEl.hidden) raceEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    return;
  }
  const metaBtn = event.target.closest('[data-router-metacog]');
  if (metaBtn) {
    const metacognition = metaBtn.dataset.routerMetacog;
    updateUltraRouter({ metacognition }, `Task metacognition set to ${metacognition.replace(/_/g, ' ')}.`);
    return;
  }
  const domBtn = event.target.closest('[data-router-domain]');
  if (domBtn) {
    selectedRouterDomain = domBtn.dataset.routerDomain;
    renderUltraRouterSection();
    return;
  }
  const pinBtn = event.target.closest('[data-router-pin]');
  if (pinBtn) {
    const dom = pinBtn.dataset.routerPinDomain;
    const pid = pinBtn.dataset.routerPin;
    const currentPin = ultraRouterData?.settings?.domainPins?.[dom];
    const nextVal = currentPin === pid ? null : pid;
    updateUltraRouter({ domainPins: { [dom]: nextVal } }, nextVal ? `Pinned ${providerById(pid)?.label || pid} for ${dom.replace(/_/g, ' ')}.` : `Unpinned ${dom.replace(/_/g, ' ')}.`);
    return;
  }
  if (event.target.closest('[data-router-save-json]')) {
    const raw = $('#ultra-benchmarks-json')?.value || '{}';
    try {
      const parsed = JSON.parse(raw);
      updateUltraRouter({ customBenchmarks: parsed }, 'Saved custom Mega Model Strengths JSON overrides.');
    } catch {
      toast('Invalid JSON in custom benchmark overrides.');
    }
    return;
  }
  if (event.target.closest('[data-router-reset]')) {
    resetUltraRouter();
  }
});
$('#ultra-router-section')?.addEventListener('change', event => {
  const slider = event.target.closest('[data-router-weight]');
  if (!slider) return;
  const weights = {};
  $$('#ultra-router-section [data-router-weight]').forEach(el => {
    weights[el.dataset.routerWeight] = Number(el.value) / 100;
  });
  updateUltraRouter({ weights }, 'Updated Ultra-Plinian routing objective weights.');
});
$('#panel-changes')?.addEventListener('input', event => {
  if (!event.target.matches('[data-diff-file-filter]')) return;
  diffFileFilter = event.target.value || '';
  const pos = event.target.selectionStart ?? diffFileFilter.length;
  changesSignature = '';
  renderChanges(selectedData?.diff || []);
  const next = $('#panel-changes [data-diff-file-filter]');
  if (next) { next.focus(); next.setSelectionRange(pos, pos); }
});
$('#panel-timeline')?.addEventListener('click', event => {
  const reportBtn = event.target.closest('[data-report-refusal]');
  if (reportBtn) { reportMissedRefusal(reportBtn.dataset.reportRefusal); return; }
  const prefBtn = event.target.closest('[data-model-pref]');
  if (prefBtn) setModelPreference(prefBtn.dataset.prefId, prefBtn.dataset.modelPref, selectedData?.task?.routing?.domain || null);
});
$('#model-connections').addEventListener('click', event => {
  if (event.target.closest('[data-refresh-connections]')) { loadModelConnections(true); return; }
  const disconnectBtn = event.target.closest('[data-disconnect-cli]');
  if (disconnectBtn) { disconnectCli(disconnectBtn.dataset.disconnectCli); return; }
  const connectBtn = event.target.closest('[data-connect-cli]');
  if (connectBtn) { connectCli(connectBtn.dataset.connectCli); return; }
  const toggleChip = event.target.closest('[data-sub-toggle-model]');
  if (toggleChip) {
    const id = toggleChip.dataset.subToggleModel;
    const model = toggleChip.dataset.modelName;
    const conn = cliConnectionsData.find(c => c.id === id);
    if (!conn || !model) return;
    const current = Array.isArray(conn.models) ? [...conn.models] : [];
    const exists = current.includes(model);
    if (exists && current.length <= 1) {
      toast(`Keep at least one ${conn.name} model enabled.`);
      return;
    }
    const next = exists ? current.filter(m => m !== model) : [...current, model];
    updateCliSettings(id, { models: next }, exists ? `Hid ${model} from Model Picker.` : `Added ${model} to Model Picker.`);
    return;
  }
  const addCustomBtn = event.target.closest('[data-sub-custom-add]');
  if (addCustomBtn) {
    const id = addCustomBtn.dataset.subCustomAdd;
    const input = $(`[data-sub-custom-input="${CSS.escape(id)}"]`);
    const model = (input?.value || '').trim();
    const conn = cliConnectionsData.find(c => c.id === id);
    if (!conn || !model) { toast('Enter a model ID first.'); return; }
    const current = Array.isArray(conn.models) ? [...conn.models] : [];
    const next = [...new Set([...current, model])];
    updateCliSettings(id, { models: next }, `Added ${model} to ${conn.name}.`).then(() => { if (input) input.value = ''; });
  }
});
$('#model-connections').addEventListener('change', event => {
  const sel = event.target.closest('[data-sub-setting-id]');
  if (!sel) return;
  const id = sel.dataset.subSettingId;
  const key = sel.dataset.subSettingKey;
  if (!id || !key) return;
  const conn = cliConnectionsData.find(c => c.id === id);
  const nextSettings = { ...(conn?.settings || {}), [key]: sel.value || null };
  updateCliSettings(id, { settings: nextSettings }, `Updated ${conn?.name || id} ${humanize(key)}.`);
});
$('#model-connections').addEventListener('keydown', event => {
  const input = event.target.closest('[data-sub-custom-input]');
  if (!input || event.key !== 'Enter') return;
  event.preventDefault();
  const id = input.dataset.subCustomInput;
  $(`[data-sub-custom-add="${CSS.escape(id)}"]`)?.click();
});

async function submitApiKey(inputOrKey, feedbackEl, provider = '') {
  const inputEl = typeof inputOrKey === 'string' ? null : inputOrKey;
  const key = inputEl ? inputEl.value : inputOrKey;
  if (!key.trim()) { setText(feedbackEl, 'Paste an API key.'); return; }
  $(feedbackEl)?.classList.remove('error');
  setText(feedbackEl, 'Connecting…');
  try {
    const payload = { key: key.trim(), ...(provider ? { provider } : {}) };
    const result = await api('/api/providers/key', { method: 'POST', body: JSON.stringify(payload) });
    if (inputEl) inputEl.value = '';
    else {
      if (feedbackEl === '#api-key-feedback' && $('#api-key-input')) $('#api-key-input').value = '';
      if (feedbackEl === '#welcome-key-feedback' && $('#welcome-key-input')) $('#welcome-key-input').value = '';
    }
    const providerName = humanize(result.provider || provider || 'provider');
    const storageNote = result.storage === 'keychain' ? ' Key saved in encrypted local vault.' : '';
    setText(feedbackEl, `Connected ${result.registered.length} ${providerName} model${result.registered.length === 1 ? '' : 's'}.${storageNote}`);
    if (result.registered.length && (!preferredProvider || !state.providers.some(p => p.id === preferredProvider && p.available !== false))) {
      preferredProvider = result.registered[0];
      try { localStorage.setItem('g0dc0d3.preferredProvider', preferredProvider); } catch {}
    }
    if (Array.isArray(result.connectedApiProviders)) state.connectedApiProviders = result.connectedApiProviders;
    await refresh();
    if (result.provider === 'openrouter') await loadOpenRouterCatalog(true);
    else if (result.provider === 'venice') await loadVeniceCatalog(true);
    else if (Object.hasOwn(directCatalogs, result.provider)) await loadDirectProviderCatalog(result.provider, true);
    renderComposer();
    if ($('#settings-dialog').open) { await Promise.all([loadServices(true), loadModelGroups(selectedModelSort)]); renderModelSettings(); }
    setVisible('#welcome-setup', false);
    const totalOr = result.provider === 'openrouter' && openrouterCatalog.models.length > result.registered.length
      ? `${openrouterCatalog.models.length} catalog · ${result.registered.length} pinned`
      : `${result.registered.length} model${result.registered.length === 1 ? '' : 's'}`;
    setText(feedbackEl, `Connected ${providerName} (${totalOr}).${storageNote}`);
    toast(`Connected ${providerName} (${totalOr}).`);
  } catch (error) {
    $(feedbackEl)?.classList.add('error');
    setText(feedbackEl, error.message);
  }
}
$('#api-key-form').addEventListener('submit', event => { event.preventDefault(); submitApiKey($('#api-key-input'), '#api-key-feedback', $('#api-key-provider')?.value || ''); });
$('#custom-model-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const provider = $('#custom-model-provider')?.value || '';
  const input = $('#custom-model-name');
  const submitBtn = $('#custom-model-submit');
  const model = (input?.value || '').trim();
  if (!provider || !model) {
    $('#custom-model-feedback')?.classList.add('error');
    setText('#custom-model-feedback', 'Choose a provider and enter a model ID.');
    return;
  }
  $('#custom-model-feedback')?.classList.remove('error');
  setText('#custom-model-feedback', `Adding ${model}…`);
  if (submitBtn) submitBtn.disabled = true;
  try {
    await addProviderModel(provider, model, { feedbackEl: '#custom-model-feedback' });
    if (input) input.value = '';
  } catch {}
  finally { if (submitBtn) submitBtn.disabled = false; }
});
$('#openrouter-filter')?.addEventListener('input', event => {
  openrouterFilter = event.target.value || '';
  renderOpenRouterCatalog();
});
$('#openrouter-refresh')?.addEventListener('click', () => { void loadOpenRouterCatalog(true); });
$('#openrouter-list')?.addEventListener('click', event => {
  const addBtn = event.target.closest('[data-or-add]');
  if (addBtn) { void addProviderModel('openrouter', addBtn.dataset.orAdd).catch(err => toast(err.message)); return; }
  const useBtn = event.target.closest('[data-or-use]');
  if (useBtn) { void selectModel(useBtn.dataset.orUse, { scope: settingsTaskId }).catch(err => toast(err.message)); return; }
  const removeBtn = event.target.closest('[data-or-remove]');
  if (removeBtn) { void removeProviderModel('openrouter', removeBtn.dataset.orRemove); }
});
for (const prov of DIRECT_CATALOG_KEYS) {
  $(`#${prov}-filter`)?.addEventListener('input', event => {
    directCatalogFilters[prov] = event.target.value || '';
    renderDirectProviderCatalog(prov);
  });
  $(`#${prov}-refresh`)?.addEventListener('click', () => { void loadDirectProviderCatalog(prov, true); });
  $(`#${prov}-list`)?.addEventListener('click', event => {
    const addBtn = event.target.closest('[data-direct-add]');
    if (addBtn) { void addProviderModel(addBtn.dataset.directProvider || prov, addBtn.dataset.directAdd).catch(err => toast(err.message)); return; }
    const useBtn = event.target.closest('[data-direct-use]');
    if (useBtn) { void selectModel(useBtn.dataset.directUse, { scope: settingsTaskId }).catch(err => toast(err.message)); return; }
    const removeBtn = event.target.closest('[data-direct-remove]');
    if (removeBtn) { void removeProviderModel(removeBtn.dataset.directProvider || prov, removeBtn.dataset.directRemove); }
  });
}
function openFinishedChange(event) {
  const launcher = event?.currentTarget || $('#command-open');
  const dialog = $('#finished-change');
  dialog.addEventListener('close', () => launcher.focus({ preventScroll: true }), { once: true });
  const patch = $('#example-patch');
  patch.innerHTML = highlightCode(patch.textContent, 'diff');
  dialog.showModal();
}
$('#welcome-example')?.addEventListener('click', openFinishedChange);
$('#welcome-key-form').addEventListener('submit', event => { event.preventDefault(); submitApiKey($('#welcome-key-input'), '#welcome-key-feedback'); });
let selectedLocalStack = 'ollama';
let lastDiscoveredLocalModels = [];
let lastScanCustomUrl = '';
let localImportBusy = false;

function clampLocalLabel(text, max = 120) {
  const s = String(text || '').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

function renderLocalScanResults() {
  const box = $('#local-scan-results');
  if (!box) return;
  const models = lastDiscoveredLocalModels;
  if (!models.length) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const savedIds = new Set((state.localProviders?.registered || []).map(r => r.id));
  for (const m of models) m.alreadyRegistered = savedIds.has(m.candidateId);
  const unadded = models.filter(m => !m.alreadyRegistered);
  box.classList.remove('hidden');
  box.innerHTML = `<div class="local-scan-head"><strong>Discovered local models (${models.length})</strong>${unadded.length > 1 ? `<button type="button" class="button button-secondary local-import-all" id="local-import-all-btn" ${localImportBusy ? 'disabled' : ''}>Import all (${unadded.length})</button>` : ''}</div>`
    + models.map((m, idx) => {
      const detail = [m.stackName, m.parameterSize, m.quantization].filter(Boolean).join(' · ');
      return `<div class="local-scan-row">
        <div class="local-saved-meta">
          <strong>${modelBrandSvg({ id: `ollama:${m.model}`, model: m.model, label: m.model }, 13)}<span>${escapeHTML(m.model)}</span></strong>
          <small>${escapeHTML(detail || m.baseUrl)}</small>
        </div>
        ${m.alreadyRegistered
          ? '<span class="meta-chip">Saved</span>'
          : `<button type="button" class="button button-secondary local-add-discovered" data-add-discovered-idx="${idx}" ${localImportBusy ? 'disabled' : ''}>+ Add</button>`}
      </div>`;
    }).join('');
}

function renderLocalModelsList() {
  const listEl = $('#local-models-list');
  if (!listEl) return;
  const saved = Array.isArray(state.localProviders?.registered) ? state.localProviders.registered : [];
  if (!saved.length) {
    listEl.innerHTML = '';
    return;
  }
  listEl.innerHTML = `<div class="local-saved-head"><span>Saved local models (${saved.length})</span><small>Auto-restored on app launch</small></div>` + saved.map(item => {
    const netLabel = item.networkClass === 'loopback' ? 'LOCAL ONLY' : item.networkClass === 'lan' ? 'LOCAL LAN' : 'CUSTOM';
    return `<div class="local-saved-row">
      <div class="local-saved-meta">
        <strong>${modelBrandSvg({ id: item.id, model: item.model, label: item.label || item.model }, 13)}<span>${escapeHTML(item.label || item.model)}</span></strong>
        <small><code>${escapeHTML(item.model)}</code> · ${escapeHTML(item.baseUrl)} · <span class="meta-chip">${escapeHTML(netLabel)}</span>${item.hasApiKey ? ' · <span class="meta-chip">Bearer key</span>' : ''}</small>
      </div>
      <button type="button" class="button button-quiet local-remove-btn" data-remove-local-model="${escapeHTML(item.id)}">Remove</button>
    </div>`;
  }).join('');
}

async function submitLocalModel(override = null) {
  const feedbackEl = '#local-model-feedback';
  const baseUrl = override ? override.baseUrl : (($('#local-model-url')?.value || '').trim() || 'http://127.0.0.1:11434/v1');
  const model = override ? override.model : ($('#local-model-name')?.value || '').trim();
  const label = override ? (override.label ? clampLocalLabel(override.label, 120) : '') : ($('#local-model-label')?.value || '').trim();
  const apiKey = override ? (override.apiKey || '') : ($('#local-model-apikey')?.value || '').trim();
  const stack = override?.stack || selectedLocalStack;
  const submitBtn = $('#local-model-submit');
  if (!model) { setText(feedbackEl, 'Enter a local model name (e.g. qwen2.5-coder:32b or hf.co/org/repo).'); $('#local-model-feedback')?.classList.add('error'); return false; }
  $('#local-model-feedback')?.classList.remove('error');
  setText(feedbackEl, `Registering ${model}…`);
  if (submitBtn) submitBtn.disabled = true;
  try {
    const payload = { baseUrl, model, tier: 'local', stack, ...(label ? { label } : {}), ...(apiKey ? { apiKey } : {}) };
    const result = await api('/api/providers/local', { method: 'POST', body: JSON.stringify(payload) });
    if (result.localProviders) state.localProviders = result.localProviders;
    if (result.id && !preferredProvider) { preferredProvider = result.id; try { localStorage.setItem('g0dc0d3.preferredProvider', preferredProvider); } catch {} }
    setText(feedbackEl, `Saved ${result.provider?.label || result.id} (persisted across restarts).`);
    if (!override) {
      if ($('#local-model-name')) $('#local-model-name').value = '';
      if ($('#local-model-label')) $('#local-model-label').value = '';
      if ($('#local-model-apikey')) $('#local-model-apikey').value = '';
    }
    await refresh();
    renderComposer();
    renderLocalModelsList();
    renderLocalScanResults();
    if ($('#settings-dialog').open) { await Promise.all([loadServices(), loadModelGroups(selectedModelSort)]); renderModelSettings(); }
    setVisible('#welcome-setup', false);
    toast(`Local model saved: ${result.provider?.label || result.id}`);
    return true;
  } catch (error) {
    $('#local-model-feedback')?.classList.add('error');
    setText(feedbackEl, error.message);
    return false;
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function removeLocalModel(id) {
  if (!id) return;
  try {
    const res = await api('/api/providers/local', { method: 'DELETE', body: JSON.stringify({ id }) });
    if (res.localProviders) state.localProviders = res.localProviders;
    await refresh();
    renderComposer();
    renderLocalModelsList();
    renderLocalScanResults();
    if ($('#settings-dialog').open) { await Promise.all([loadServices(), loadModelGroups(selectedModelSort)]); renderModelSettings(); }
    toast(`Removed local model ${id.replace(/^local:/, '')}.`);
  } catch (error) {
    toast(error.message);
  }
}

async function scanLocalServers() {
  if (localImportBusy) return;
  const btn = $('#local-scan-btn');
  const feedbackEl = '#local-model-feedback';
  if (btn) { btn.disabled = true; btn.textContent = 'Scanning…'; }
  $('#local-model-feedback')?.classList.remove('error');
  setText(feedbackEl, 'Probing local Ollama, LM Studio, llama.cpp, vLLM, MLX, TGI, SGLang, and Jan…');
  try {
    const customBaseUrl = ($('#local-model-url')?.value || '').trim().replace(/\/$/, '');
    const customApiKey = ($('#local-model-apikey')?.value || '').trim();
    lastScanCustomUrl = customBaseUrl ? (customBaseUrl.endsWith('/v1') ? customBaseUrl : `${customBaseUrl}/v1`) : '';
    const res = await api('/api/providers/local/discover', {
      method: 'POST',
      body: JSON.stringify({ baseUrl: customBaseUrl, apiKey: customApiKey })
    });
    if (res.localProviders) state.localProviders = res.localProviders;
    const reachable = (res.stacks || []).filter(s => s.reachable);
    const models = Array.isArray(res.models) ? res.models : [];
    lastDiscoveredLocalModels = models;
    setText(feedbackEl, reachable.length
      ? `Found ${models.length} model${models.length === 1 ? '' : 's'} across ${reachable.map(s => s.name).join(', ')}.`
      : 'No local inference servers responded on default ports. Start Ollama, LM Studio, llama-server, vLLM, or MLX and retry.');
    renderLocalScanResults();
    renderLocalModelsList();
  } catch (error) {
    $('#local-model-feedback')?.classList.add('error');
    setText(feedbackEl, error.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Scan local servers'; }
  }
}

function scopedApiKeyForDiscovered(item) {
  const key = ($('#local-model-apikey')?.value || '').trim();
  if (!key || !lastScanCustomUrl) return '';
  const itemUrl = String(item?.baseUrl || '').trim().replace(/\/$/, '');
  return itemUrl === lastScanCustomUrl ? key : '';
}

async function loadHuggingFaceRecipes() {
  const ref = ($('#local-hf-repo')?.value || '').trim();
  const fb = '#local-hf-feedback';
  const box = $('#local-hf-recipes');
  if (!ref) { setText(fb, 'Paste a HuggingFace repo (e.g. unsloth/Qwen3-Coder-30B-A3B-GGUF:Q4_K_M).'); $(fb)?.classList.add('error'); return; }
  $(fb)?.classList.remove('error');
  try {
    const res = await api('/api/providers/local/hf-recipes', { method: 'POST', body: JSON.stringify({ ref }) });
    setText(fb, `Launch commands ready for ${res.repo}${res.quant ? `:${res.quant}` : ''}.`);
    if (box) {
      box.classList.remove('hidden');
      const items = [
        ['Ollama', res.recipes.ollama],
        ['llama.cpp', res.recipes.llamacpp],
        ['vLLM', res.recipes.vllm],
        ['MLX (Apple Silicon)', res.recipes.mlx],
        ['HuggingFace TGI', res.recipes.tgi],
      ];
      box.innerHTML = items.map(([name, cmd]) => `<div class="local-hf-recipe-row"><span>${escapeHTML(name)}</span><code>${escapeHTML(cmd)}</code><button type="button" class="button button-quiet" data-copy-hf-cmd="${escapeHTML(cmd)}">Copy</button></div>`).join('');
    }
  } catch (error) {
    $(fb)?.classList.add('error');
    setText(fb, error.message);
  }
}

async function pullHuggingFaceIntoOllama() {
  const ref = ($('#local-hf-repo')?.value || '').trim();
  const fb = '#local-hf-feedback';
  const btn = $('#local-hf-pull-btn');
  if (!ref) { setText(fb, 'Paste a HuggingFace GGUF repo (e.g. unsloth/Qwen3-Coder-30B-A3B-GGUF:Q4_K_M).'); $(fb)?.classList.add('error'); return; }
  $(fb)?.classList.remove('error');
  setText(fb, `Pulling ${ref} into local Ollama (this may take a few minutes for large GGUFs)…`);
  if (btn) { btn.disabled = true; btn.textContent = 'Pulling…'; }
  try {
    const res = await api('/api/providers/local/ollama-pull', { method: 'POST', body: JSON.stringify({ model: ref }) });
    if (res.localProviders) state.localProviders = res.localProviders;
    setText(fb, `Pulled & registered ${res.pulled} in Ollama!`);
    await refresh();
    renderComposer();
    renderLocalModelsList();
    if ($('#settings-dialog').open) { await Promise.all([loadServices(), loadModelGroups(selectedModelSort)]); renderModelSettings(); }
    toast(`Pulled ${res.pulled} into Ollama.`);
  } catch (error) {
    $(fb)?.classList.add('error');
    setText(fb, error.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Pull into Ollama'; }
  }
}

$('#local-model-form')?.addEventListener('submit', event => { event.preventDefault(); submitLocalModel(); });
$('#local-scan-btn')?.addEventListener('click', () => { void scanLocalServers(); });
$('#local-hf-recipes-btn')?.addEventListener('click', () => { void loadHuggingFaceRecipes(); });
$('#local-hf-pull-btn')?.addEventListener('click', () => { void pullHuggingFaceIntoOllama(); });
$('#local-stack-presets')?.addEventListener('click', event => {
  const chip = event.target.closest('[data-local-preset]');
  if (!chip) return;
  selectedLocalStack = chip.dataset.localPreset || 'custom';
  $$('#local-stack-presets .local-preset-chip').forEach(b => b.classList.toggle('is-active', b === chip));
  const urlInput = $('#local-model-url');
  const nameInput = $('#local-model-name');
  if (urlInput && chip.dataset.url) urlInput.value = chip.dataset.url;
  if (nameInput && chip.dataset.placeholder) nameInput.placeholder = chip.dataset.placeholder;
  nameInput?.focus();
});
$('#local-models-list')?.addEventListener('click', event => {
  const rm = event.target.closest('[data-remove-local-model]');
  if (rm) void removeLocalModel(rm.dataset.removeLocalModel);
});
$('#local-scan-results')?.addEventListener('click', async event => {
  if (localImportBusy) return;
  const one = event.target.closest('[data-add-discovered-idx]');
  if (one) {
    const item = lastDiscoveredLocalModels[Number(one.dataset.addDiscoveredIdx)];
    if (!item) return;
    one.disabled = true;
    const ok = await submitLocalModel({
      baseUrl: item.baseUrl,
      model: item.model,
      stack: item.stack,
      label: clampLocalLabel(`${item.model} · ${item.stackName}`, 120),
      apiKey: scopedApiKeyForDiscovered(item),
    });
    if (ok) { item.alreadyRegistered = true; renderLocalScanResults(); }
    else one.disabled = false;
    return;
  }
  const allBtn = event.target.closest('#local-import-all-btn');
  if (allBtn) {
    localImportBusy = true;
    const scanBtn = $('#local-scan-btn');
    if (scanBtn) scanBtn.disabled = true;
    renderLocalScanResults();
    try {
      const pending = lastDiscoveredLocalModels.filter(m => !m.alreadyRegistered).map(m => ({ ...m }));
      let added = 0;
      for (const item of pending) {
        const ok = await submitLocalModel({
          baseUrl: item.baseUrl,
          model: item.model,
          stack: item.stack,
          label: clampLocalLabel(`${item.model} · ${item.stackName}`, 120),
          apiKey: scopedApiKeyForDiscovered(item),
        });
        if (ok) added++;
      }
      toast(`Imported ${added} local model${added === 1 ? '' : 's'}.`);
    } finally {
      localImportBusy = false;
      if (scanBtn) scanBtn.disabled = false;
      renderLocalScanResults();
    }
  }
});
$('#local-hf-recipes')?.addEventListener('click', event => {
  const copyBtn = event.target.closest('[data-copy-hf-cmd]');
  if (!copyBtn) return;
  const cmd = copyBtn.dataset.copyHfCmd || '';
  navigator.clipboard?.writeText(cmd).then(() => toast('Copied command to clipboard.')).catch(() => {});
});

$('#sidebar-toggle').addEventListener('click', () => setSidebar($('#sidebar-toggle').getAttribute('aria-expanded') !== 'true'));
$('#inspector-toggle').addEventListener('click', () => setInspector(!document.body.classList.contains('inspector-open'), true));
$('#inspector-close').addEventListener('click', () => setInspector(false, true));
$('#sidebar-backdrop').addEventListener('click', () => {
  if (document.body.classList.contains('inspector-open')) setInspector(false, true);
  else setSidebar(false);
});
const modalDialogStack = [];
if (typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype?.showModal) {
  const origShowModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function trackedShowModal(...args) {
    const idx = modalDialogStack.indexOf(this);
    if (idx >= 0) modalDialogStack.splice(idx, 1);
    modalDialogStack.push(this);
    return origShowModal.apply(this, args);
  };
}
document.addEventListener('close', (event) => {
  const idx = modalDialogStack.indexOf(event.target);
  if (idx >= 0) modalDialogStack.splice(idx, 1);
}, true);

let backdropDownDialog = null;
const isOutsideDialogRect = (dlg, event) => {
  if (!dlg || dlg.tagName !== 'DIALOG' || !dlg.open || event.target !== dlg) return false;
  if (dlg.closest('#code-dock') || dlg.dataset.backdropDismiss === 'false') return false;
  const rect = dlg.getBoundingClientRect();
  if (!rect.width && !rect.height) return false;
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
};
document.addEventListener('pointerdown', (event) => {
  backdropDownDialog = isOutsideDialogRect(event.target, event) ? event.target : null;
}, true);
document.addEventListener('click', (event) => {
  const dlg = backdropDownDialog;
  backdropDownDialog = null;
  if (!dlg || dlg !== event.target || !isOutsideDialogRect(dlg, event)) return;
  const cancelEvent = new Event('cancel', { cancelable: true });
  if (dlg.dispatchEvent(cancelEvent)) dlg.close();
});

document.addEventListener('keydown', (event) => {
  // Resolve top-most stacked modal dialog first so nested Escape closes ONLY the top dialog (never both)
  let openModalDialog = null;
  for (let i = modalDialogStack.length - 1; i >= 0; i -= 1) {
    const dlg = modalDialogStack[i];
    if (dlg?.isConnected && dlg.open && !dlg.closest('#code-dock')) { openModalDialog = dlg; break; }
  }
  if (!openModalDialog) openModalDialog = event.target?.closest?.('dialog[open]:not(#code-dock dialog)') || $$('dialog[open]:not(#code-dock dialog)').at(-1);
  if (openModalDialog && event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) {
    // Lightweight focus trap inside active modal dialog
    const focusables = [...openModalDialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
      .filter(el => el.offsetParent !== null && !el.closest('[hidden], .hidden'));
    if (focusables.length) {
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || !openModalDialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && (document.activeElement === last || !openModalDialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
        return;
      }
    }
  }
  if (openModalDialog && event.key === 'Escape' && !event.isComposing) {
    event.preventDefault();
    event.stopImmediatePropagation();
    lastDialogCloseAt = Date.now();
    const cancelEvent = new Event('cancel', { cancelable: true });
    if (openModalDialog.dispatchEvent(cancelEvent)) openModalDialog.close();
    return;
  }
  if ($('#command-palette-dialog')?.open && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('#command-palette-dialog').close(); return; }
  if ($('dialog[open]:not(#code-dock dialog)')) return;
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault(); openCommands(); return;
  }
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key === ',') {
    event.preventDefault(); openSettings('general'); return;
  }
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'n') {
    event.preventDefault(); newConversation(); $('#composer-input')?.focus(); return;
  }
}, true);
document.addEventListener('keydown', (event) => {
  if ($('dialog[open]:not(#code-dock dialog)')) return;
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'g') {
    event.preventDefault();
    toggleProjectPopover();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'p') {
    event.preventDefault();
    const task = selectedData?.task?.id === selectedId ? selectedData.task : null;
    if (!task || (!ACTIVE.has(task.status) && !task.draining && !isCrewBusy(task) && (!TERMINAL.has(task.status) || (task.status === 'completed' && task.workspaceKind === 'conversation')))) {
      togglePlanMode(task);
    }
    return;
  }
  const editing = event.target?.closest?.('input, textarea, select, [contenteditable="true"]');
  let shortcutsReturnFocus = null;
  if (event.key === '?' && !editing && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    dismissDrawers();
    const sd = $('#shortcuts-dialog');
    if (sd && !sd.open) {
      shortcutsReturnFocus = document.activeElement;
      sd.showModal();
      sd.querySelector('.dialog-close')?.focus();
      sd.addEventListener('close', () => {
        shortcutsReturnFocus?.focus?.({ preventScroll: true });
        shortcutsReturnFocus = null;
      }, { once: true });
    }
    return;
  }
  if (!editing && !event.metaKey && !event.ctrlKey && !event.altKey && /^[1-5]$/.test(event.key)) {
    const visibleTabs = $$('.workspace-tab:not(.hidden)');
    const tab = visibleTabs[Number(event.key) - 1];
    if (tab) { event.preventDefault(); tab.click(); }
    return;
  }
  if (event.key === '/' && !editing && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    if (narrowLayout.matches) { setInspector(false); setSidebar(false); }
    $('#composer-input').focus(); return;
  }
  if (event.key === 'Tab' && narrowLayout.matches) {
    const drawer = document.body.classList.contains('inspector-open') ? $('#inspector') : document.body.classList.contains('sidebar-open') ? $('#sidebar') : null;
    if (drawer) {
      const items = $$('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])', drawer).filter(element => element.getClientRects().length && !element.closest('[inert]'));
      const first = items[0], last = items.at(-1);
      if (first && ((!event.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) || (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))))) {
        event.preventDefault(); (event.shiftKey ? last : first).focus();
      }
    }
    return;
  }
  if (!editing && currentTab === 'changes' && (event.key === 'j' || event.key === 'k')) {
    const items = $$('.diff-file-item');
    if (items.length > 1) {
      const currentIdx = items.findIndex(el => el.classList.contains('selected'));
      const next = event.key === 'j' ? Math.min(currentIdx + 1, items.length - 1) : Math.max(currentIdx - 1, 0);
      if (next !== currentIdx) { items[next].click(); items[next].scrollIntoView({ block: 'nearest' }); }
      event.preventDefault();
    }
    return;
  }
  if (!editing && !event.metaKey && !event.ctrlKey && !event.altKey && (event.key === '[' || event.key === ']')) {
    const visibleTabs = $$('.workspace-tab:not(.hidden)');
    const idx = visibleTabs.findIndex(tab => tab.dataset.tab === currentTab);
    if (idx >= 0) {
      const next = event.key === ']' ? Math.min(idx + 1, visibleTabs.length - 1) : Math.max(idx - 1, 0);
      if (next !== idx) visibleTabs[next]?.click();
      event.preventDefault();
    }
    return;
  }
  if (event.key !== 'Escape') return;
  const consumeEsc = () => {
    lastDialogCloseAt = Date.now();
    event.preventDefault();
    event.stopPropagation();
  };
  const openRowMenu = $('.task-row-menu:not(.hidden)');
  if (openRowMenu) {
    const trig = openRowMenu.closest('.task-item-row')?.querySelector('[data-task-menu-trigger]');
    $$('.task-row-menu:not(.hidden)').forEach(m => m.classList.add('hidden'));
    $$('.task-item-row.menu-open').forEach(r => r.classList.remove('menu-open'));
    $$('[data-task-menu-trigger][aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    trig?.focus();
    consumeEsc();
    return;
  }
  if (!$('#overseer-popover')?.classList.contains('hidden')) {
    toggleOverseerPopover(false);
    $('#overseer-toggle')?.focus();
    consumeEsc();
    return;
  }
  if (!$('#theme-popover')?.classList.contains('hidden')) {
    window.G0DThemes?.togglePopover?.(false);
    $('#theme-toggle')?.focus();
    consumeEsc();
    return;
  }
  if ($('#conclave-dock')?.classList.contains('is-expanded')) {
    $('#conclave-expand')?.click();
    consumeEsc();
    return;
  }
  if ($('#browser-dock')?.classList.contains('is-expanded')) {
    $('#bl-expand')?.click();
    consumeEsc();
    return;
  }
  if ($('#visualizer-dock')?.classList.contains('is-expanded')) {
    $('#viz-expand-btn')?.click();
    consumeEsc();
    return;
  }
  if ($('#composer-shell')?.classList.contains('composer-options-open')) {
    setComposerOptionsOpen(false);
    $('#composer-options-toggle')?.focus();
    consumeEsc();
    return;
  }
  const taskMenu = $('.task-more[open]');
  if(taskMenu){taskMenu.open=false;$('summary',taskMenu)?.focus();consumeEsc();return;}
  if (document.body.classList.contains('inspector-open')) { setInspector(false, true); consumeEsc(); return; }
  if (narrowLayout.matches && document.body.classList.contains('sidebar-open')) { setSidebar(false); $('#sidebar-toggle').focus(); consumeEsc(); return; }
  const zoomOverlay = $('.preview-overlay');
  if (zoomOverlay) { zoomOverlay.remove(); consumeEsc(); return; }
  if (artifactDockState.open) {
    if (!artifactDockState.inspectMode && !artifactDockState.fullscreen) {
      closeArtifactDock({ recordDismiss: true });
      consumeEsc();
    } else {
      event.preventDefault();
    }
    return;
  }
  if ($('.task-row-menu:not(.hidden)')) { closeAllTaskRowMenus(); consumeEsc(); return; }
  if (window.G0DVisualizer?.isOpen?.()) { window.G0DVisualizer.close(); consumeEsc(); return; }
  if (window.G0DConclave?.isOpen?.()) {
    if (!window.G0DConclave.handleEscape?.()) window.G0DConclave.close();
    consumeEsc();
    return;
  }
  if (window.G0DBrowserLive?.isOpen?.()) { window.G0DBrowserLive.close(); consumeEsc(); return; }
  if (document.body.classList.contains('code-open')) { window.closeChatCode?.(); consumeEsc(); return; }
  const activeTaskNow = selectedData?.task?.id === selectedId ? selectedData.task : null;
  if (activeTaskNow && ACTIVE.has(activeTaskNow.status) && !$('#composer-input')?.value?.trim()) {
    event.preventDefault();
    taskAction('pause');
    return;
  }
  if (document.activeElement === $('#composer-input')) {
    event.preventDefault();
    $('#composer-input').blur();
  }
});

$('#task-list')?.addEventListener('contextmenu', (event) => {
  const row = event.target.closest('.task-item-row');
  if (!row || row.classList.contains('is-renaming')) return;
  event.preventDefault();
  openTaskRowMenu(row, { x: event.clientX, y: event.clientY });
});
$('#task-list')?.addEventListener('scroll', () => closeAllTaskRowMenus(), { passive: true });
narrowLayout.addEventListener('change', (event) => {
  if (!event.matches) document.body.classList.remove('sidebar-open');
  syncPanels();
});
$('.workspace-tabs').addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = $$('.workspace-tab:not(.hidden)');
  const index = tabs.indexOf(document.activeElement);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].click(); tabs[next].focus();
});
$('#welcome-create')?.addEventListener('click', () => {
  if ($('#settings-dialog')?.open) $('#settings-dialog').close();
  openCreate();
});
$('#sidebar-filter-bar')?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-sidebar-filter]');
  if (!btn) return;
  const next = btn.dataset.sidebarFilter;
  if (!['all', 'chats', 'projects'].includes(next) || next === sidebarFilter) return;
  sidebarFilter = next;
  renderTasks(true);
});
$('#godcode-open-repo')?.addEventListener('click', () => {
  openCreate(undefined, { source: 'project', objective: $('#composer-input')?.value || '', composerOrigin: selectedId || 'welcome' });
});
$('#godcode-open-worktrees')?.addEventListener('click', () => {
  $('#open-worktrees')?.click();
});
$('#godcode-open-fixtures')?.addEventListener('click', () => openCreate());
$('#task-search').title = 'Find a task (⌘K / Ctrl+K)';
$('#task-search').setAttribute('aria-keyshortcuts', 'Meta+K Control+K');
$('#task-search').addEventListener('input', () => renderTasks(true));
$('#panel-timeline')?.addEventListener('toggle', event => {
  const det = event.target;
  if (det?.matches?.('details[data-disclosure]')) {
    det.dataset.userToggled = '1';
    if (det.open) userClosedDetails.delete(det.dataset.disclosure);
    else userClosedDetails.add(det.dataset.disclosure);
  }
}, true);
$('#task-content').addEventListener('wheel', event => {
  if (event.deltaY < 0) autoFollowPinned = false;
}, { passive: true });
$('#task-content').addEventListener('scroll', updateLatestButton, { passive: true });
let latestResizeRaf = 0;
const latestResizeObs = new ResizeObserver(() => {
  if (latestResizeRaf) return;
  latestResizeRaf = requestAnimationFrame(() => { latestResizeRaf = 0; updateLatestButton(); });
});
latestResizeObs.observe($('#task-content'));
if ($('#panel-timeline')) latestResizeObs.observe($('#panel-timeline'));
$('#jump-latest').addEventListener('click', () => {
  autoFollowPinned = true;
  const scroller = $('#task-content');
  scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
  scroller.focus({ preventScroll: true });
  updateLatestButton();
});
$('#create-fixture').addEventListener('change', updateFixtureHelp);
$('#create-workflow')?.addEventListener('change', () => {
  const w = state.workflows?.find(item => item.name === $('#create-workflow').value);
  setText('#create-workflow-help', w ? w.description : 'Presets adjust recovery depth, execution grants, and call budgets.');
});
$('#create-preferred').addEventListener('change',()=>{ createPreferredSelections.set(createSource,$('#create-preferred').value); renderCreateProviders(); createProviderSelections.set(createSource,new Set(orderedProviders($$('#create-providers input:checked').map(input=>input.value),$('#create-preferred').value))); if(createComposerOrigin)composerProviderDrafts.set(createComposerOrigin,new Map(createProviderSelections)); });
$('#create-providers').addEventListener('change', () => {
  createProviderSelections.set(createSource, new Set(orderedProviders($$('#create-providers input:checked').map(input => input.value), $('#create-preferred').value)));
  if (createComposerOrigin) composerProviderDrafts.set(createComposerOrigin, new Map(createProviderSelections));
  updateCreateAvailability();
});
$('#create-objective').addEventListener('input', () => { if (createSource === 'project') createProjectObjective = $('#create-objective').value; updateCreateAvailability(); });
$('#create-dialog').addEventListener('close', () => {
  if (createComposerOrigin) {
    composerProviderDrafts.set(createComposerOrigin, new Map(createProviderSelections));
    const draft = createSource === 'project' ? $('#create-objective').value : createProjectObjective;
    saveComposerDraft(createComposerOrigin, draft);
    if (composerScope === createComposerOrigin) { $('#composer-input').value = draft; resizeComposer(); }
  }
  renderComposer();
});
$('#create-recent-projects')?.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-recent-create-path]');
  if (!chip) return;
  const val = chip.dataset.recentCreatePath || '';
  if (!val) return;
  $('#create-source-path').value = val;
  void previewImport();
});
$('#create-source-path').addEventListener('input', () => {
  importPreview = null;
  importPreviewVersion += 1;
  importPreviewBusy = false;
  $('#preview-import').disabled = false;
  setText('#preview-import', 'Preview copy');
  $('#import-preview').innerHTML = '';
  updateCreateAvailability();
  clearTimeout(autoPreviewTimer);
  const val = $('#create-source-path').value.trim();
  if (createSource === 'project' && /^(\/|~\/|[A-Za-z]:[\\/])/.test(val) && val.length >= 2) {
    autoPreviewTimer = setTimeout(() => {
      if (createSource === 'project' && $('#create-source-path').value.trim() === val) {
        void previewImport({ silentError: true });
      }
    }, 350);
  }
});
$('#preview-import').addEventListener('click', () => previewImport());
$('#create-form').addEventListener('submit', createTask);


$('#route-form').addEventListener('change',event=>{
  if(routeBusy)return;
  if(event.target.name==='route-primary')$('#route-preferred').value=event.target.value;
  routeDirty=true;
  saveRoute({preventDefault(){}});
});
$('#route-form').addEventListener('submit', saveRoute);
$('#benchmark-open')?.addEventListener('click', openBenchmark);
$('#benchmark-run').addEventListener('click', runBenchmark);
$('#about-open').addEventListener('click', () => { dismissDrawers(); renderAbout(); if (!$('#about-dialog').open) $('#about-dialog').showModal(); });
$('#security-posture-pill')?.addEventListener('click', () => { toggleOverseerPopover(false); openSettings('privacy'); });
$('#loops-sidebar-btn')?.addEventListener('click', () => {
  toggleOverseerPopover(false);
  closeAllRightDocks();
  if (narrowLayout.matches) setSidebar(false);
  window.G0DLoops?.open?.();
});
window.returnToWorkspaceFromLoops = () => {
  if (selectedId && selectedData?.task) {
    setVisible('#task-workspace', true);
    setVisible('#welcome', false);
  } else {
    renderEmpty();
  }
};
window.openTaskFromLoops = (taskId) => {
  if (taskId) void selectTask(taskId);
};
window.openSettingsFromLoops = (tab = 'schedules') => {
  openSettings(tab);
};
$('#overseer-toggle')?.addEventListener('click', event => { event.stopPropagation(); toggleOverseerPopover(); });
$('#overseer-popover')?.addEventListener('click', async event => {
  event.stopPropagation();
  if (event.target.closest('[data-close-overseer-popover]')) { toggleOverseerPopover(false); return; }
  const toggleBtn = event.target.closest('[data-overseer-pop-toggle]');
  if (toggleBtn) {
    const val = toggleBtn.dataset.overseerPopToggle;
    if (val === 'off') await updateOverseerSettings({ enabled: false });
    else if (val) await updateOverseerSettings({ enabled: true, providerId: val });
    return;
  }
  const postureBtn = event.target.closest('[data-overseer-posture]');
  if (postureBtn) {
    await updateOverseerSettings({ posture: postureBtn.dataset.overseerPosture });
    return;
  }
  if (event.target.closest('[data-overseer-consult-now]')) {
    if (!selectedId || overseerBusy) return;
    overseerBusy = true;
    renderOverseerEdge();
    try {
      const res = await api(`/api/tasks/${encodeURIComponent(selectedId)}/overseer-consult`, { method: 'POST', body: JSON.stringify({}) });
      toast(`✦ Overseer (${res.advice?.status || 'reviewed'}): ${res.advice?.diagnosis || 'Guidance injected for next turn.'}`);
      await refresh();
    } catch (error) {
      toast(error.message || 'Overseer consultation failed.');
    } finally {
      overseerBusy = false;
      renderOverseerEdge();
    }
    return;
  }
  if (event.target.closest('[data-overseer-pop-clear]')) {
    try {
      const res = await api('/api/learning/patterns', { method: 'DELETE', body: '{}' });
      if (res.overseer) { overseerData = res.overseer; state.overseer = res.overseer; }
      renderOverseerSection();
      renderOverseerEdge();
      toast('Cleared learned refusal signatures.');
    } catch (error) { toast(error.message); }
    return;
  }
  if (event.target.closest('[data-overwatch-sweep-now]')) {
    await runOverwatchSweepAction();
    return;
  }
  if (event.target.closest('[data-advisor-analyze-now]')) {
    toggleOverseerPopover(false);
    await runAdvisorAnalyzeAction({ openSettingsAfter: true });
    return;
  }
  if (event.target.closest('[data-overseer-pop-settings]')) {
    toggleOverseerPopover(false);
    openSettings('autonomy', { scrollTo: '#overseer-section' });
  }
});
$('#overseer-popover')?.addEventListener('change', event => {
  const t = event.target;
  if (t.id === 'overseer-pop-primary') {
    const val = t.value || null;
    updateOverseerSettings({ providerId: val, enabled: Boolean(val) });
  } else if (t.id === 'overseer-pop-backup') {
    updateOverseerSettings({ backupProviderId: t.value || null });
  } else if (t.id === 'overseer-pop-judge') {
    updateOverseerSettings({ autoJudgeAmbiguous: t.checked });
  } else if (t.id === 'overseer-pop-unblock') {
    updateOverseerSettings({ autoUnblockStuck: t.checked });
  } else if (t.id === 'overseer-pop-audit') {
    updateOverseerSettings({ autoAuditCompletion: t.checked });
  } else if (t.id === 'overseer-pop-coach') {
    updateOverseerSettings({ autoCoachLongRuns: t.checked });
  }
});
$('#panel-timeline')?.addEventListener('click', (event) => {
  const inlineApply = event.target.closest('[data-advisor-apply-inline]');
  if (inlineApply) { applyAdvisorProposalAction(inlineApply.dataset.advisorApplyInline); return; }
  if (event.target.closest('[data-advisor-open-panel]')) { openSettings('advisor'); }
});
const flushPendingOverseerHtml = (el) => {
  if (!el?.dataset?.pendingHtml || overseerBusy || overwatchBusy || advisorBusy) return;
  const focusedEl = document.activeElement;
  if (focusedEl && el.contains(focusedEl) && isTextEntryEl(focusedEl)) return;
  const next = el.dataset.pendingHtml;
  delete el.dataset.pendingHtml;
  el.dataset.lastHtml = next;
  el.innerHTML = next;
};
$('#overseer-popover')?.addEventListener('focusout', () => setTimeout(() => flushPendingOverseerHtml($('#overseer-popover-body')), 0));
$('#overseer-section')?.addEventListener('focusout', () => setTimeout(() => flushPendingOverseerHtml($('#overseer-section')), 0));
document.addEventListener('toggle', event => {
  const el = event.target;
  if (el?.matches?.('.thinking-block.thinking-live')) {
    streamThinkingExpanded = el.open;
    const isActivelyThinking = Boolean(streamThinking && streamThinkingActive && !streamText);
    const segSuffix = streamThinkingSegments > 1 ? ` · ${streamThinkingSegments} passes` : '';
    const metaEl = $('.thinking-meta', el);
    if (metaEl) metaEl.textContent = formatLiveThinkingMeta(streamThinking, isActivelyThinking, el.open) + segSuffix;
    if (el.open) {
      const body = $('.stream-thinking-body', el);
      if (body) body.scrollTop = body.scrollHeight;
    }
  }
}, true);
document.addEventListener('click', event => {
  const pop = $('#overseer-popover');
  if (pop && !pop.classList.contains('hidden') && event.target?.isConnected && !pop.contains(event.target) && !event.target.closest('#overseer-toggle')) {
    toggleOverseerPopover(false);
  }
});
window.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    const pop = $('#overseer-popover');
    if (pop && !pop.classList.contains('hidden')) toggleOverseerPopover(false);
  }
});
$('#copy-id').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(selectedId ?? ''); toast('Task ID copied.'); }
  catch { toast('Clipboard is unavailable. The full task ID is in the activity ledger.'); }
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.addEventListener('online', refresh);
try {
  syncPanels();
  syncWorkspaceContext(null);
  syncComposerShortcutHints();
  renderComposer();
} catch (error) {
  console.error('Initial UI setup error:', error);
}
let lastActiveWorkAt = Date.now();
function hasActiveWorkForPolling() {
  if (streamSource) return true;
  if (Array.isArray(state?.tasks) && state.tasks.some(t => ACTIVE.has(t.status) || t.draining || t.crewBusy)) return true;
  if (selectedData?.task && (ACTIVE.has(selectedData.task.status) || selectedData.task.draining)) return true;
  return false;
}
function scheduleRefresh() {
  if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
  if (document.hidden) return;
  const activeNow = hasActiveWorkForPolling();
  if (activeNow) lastActiveWorkAt = Date.now();
  const intervalMs = activeNow ? 1100 : (Date.now() - lastActiveWorkAt < 10000 ? 1500 : 4000);
  refreshTimer = setTimeout(async () => {
    refreshTimer = null;
    if (!document.hidden) await refresh();
    scheduleRefresh();
  }, intervalMs);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
  } else {
    refresh().finally(scheduleRefresh);
  }
});
async function initializeSession() {
  const token = new URLSearchParams(location.hash.slice(1)).get('session');
  if (token) {
    history.replaceState(null, '', location.pathname + location.search);
    try { await api('/api/session', {method: 'POST', body: JSON.stringify({token})}); }
    catch (error) { setVisible('#initial-loading', false); errorIn('#global-error', error); return; }
  }
  await refresh();
  await loadSkills(selectedId);
  scheduleRefresh();
}
window.addEventListener('hashchange', () => {
  if (new URLSearchParams(location.hash.slice(1)).has('session')) initializeSession();
});

/* ── Theme toggle (handled by public/themes.js 8-theme engine) ── */
window.toast = toast;
