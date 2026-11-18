/* Optional SAO adapter for dsh-better-sidebar 0.24.1–0.30.1 and native right tabs.
 *
 * Merge saoBetterSidebarSelectors().components into appearance's componentSelector,
 * and append saoBetterSidebarCSS(materialBase) AFTER its generic component CSS.
 * The existing marking loop owns data-sao-component / --sao-component-alpha.
 * transparent is also exposed for structural-root classification; this helper
 * already emits its background rule, so callers need not emit that rule twice.
 *
 * Data attributes are preferred. Exact class fallbacks were checked against
 * shipped 0.30.1 source and compiled maps; future hashes may need another audit.
 * Floating detail windows and Browser panes keep their separate material.
 */
function saoBetterSidebarSelectors() {
  const scope = ':is([data-sao-right-pane],[data-dsh-native-tab-host],[data-dsh-bottom-panel])';
  const outsideWindows = ':not(:where([data-floating-window],[data-floating-window] *,[data-sao-browser-pane],[data-sao-browser-pane] *))';
  const protectedContent = ':is([data-sidebar-browser-frame],.bZwPEG_root,[data-sidebar-terminal],.xterm,.cm-editor,[data-code-preview],[data-html-preview],[data-pdf-preview],[data-image-preview],[data-excel-preview],iframe,webview)';
  const outsideRenderers = `:not(:where(${protectedContent},${protectedContent} *))`;
  const inside = selector => `${scope} ${selector}${outsideWindows}${outsideRenderers}`;
  return {
    components: [
      inside(':is([data-graph-node][data-depth],.d2hvtW_node)'),
      inside(':is([data-team-board],.d2hvtW_teamBoard)'),
      inside('.d2hvtW_jobsDrawer'),
      inside('[data-graph-controls]'),
      inside('.nArs4W_tabBar'),
      inside('.nArs4W_paneCard'),
      // Local fields/chrome only. Editors, diffs, document pixels, terminals and
      // Browser retain their own opaque/semantic rendering and keyboard states.
      inside(':is(.nArs4W_editorPathInput,.nArs4W_editorSearchInput,.nArs4W_explorerRenameInput,.nArs4W_explorerSelectionBar,.nArs4W_gitDiffTabHeader)'),
      inside(':is(.bdiHEa_head,.bdiHEa_scmHeader,.bdiHEa_commitInputWrap,.EKL9oq_toolbar)'),
      inside('[data-files-page]>div:has(>[data-files-path])'),
      inside('[data-textpreview-state]>div:has(>[data-textpreview-path])'),
      inside('[data-files-navigator]'),
      inside('[data-files-navigator] div:has(>input[data-files-search])'),
      '[role="dialog"][data-shortcut-modal="settings"] ._2vuxea_section > ._2vuxea_group' + outsideWindows
    ].join(','),
    composers: inside('._4BEzFa_sidechatComposer'),
    transparent: [
      `${scope}${outsideWindows}`,
      inside(':is([data-dsh-pane],.nArs4W_pane)'),
      inside('.bdiHEa_root')
    ].join(',')
  };
}

function saoBetterSidebarCSS(materialBase) {
  const { components, transparent } = saoBetterSidebarSelectors();
  const base = materialBase || 'var(--dsw-alias-bg-base,#f4f6f9)';
  const scope = ':is([data-sao-right-pane],[data-dsh-native-tab-host],[data-dsh-bottom-panel])';
  const node = `${scope} :is([data-graph-node][data-depth],.d2hvtW_node)[data-sao-component]:not(:where([data-floating-window] *,[data-sao-browser-pane] *))`;
  const workflow = `${node}:is(:has([data-card-kind="workflow"]),.d2hvtW_nodeWorkflow)`;
  const entry = `${scope} .nArs4W_paneCard[data-sao-component]:not(:where([data-floating-window] *,[data-sao-browser-pane] *))`;
  const hover = 'var(--dsw-alias-interactive-bg-hover)';
  const workflowTint = 'color-mix(in srgb,var(--dsw-alias-state-business-primary) 6%,transparent)';
  return `
/* One neutral fill per component, no new positioning or pseudo-elements.
 * At --sao-component-alpha:0% the neutral layer contributes no paint; at 100%
 * it is opaque. Semantic tints, hover fills and disabled/settled opacity retain
 * their own meaning at both endpoints. Scene compensation stays in appearance.
 */
${transparent}{background:transparent!important}
:is(${components})[data-sao-component]{
  --sao-bs-neutral-fill:color-mix(in srgb,${base} var(--sao-component-alpha,100%),transparent);
  /* Undo ONLY the generic component rule's inherited layer-2 reset. Otherwise
   * settings switches/icon chips lose their native token inside a marked group.
   * No token is changed on body, a whole pane or third-party semantic controls.
   */
  --dsw-alias-bg-layer-2:inherit!important;
  background:var(--sao-bs-neutral-fill)!important;
}
/* The outer graph node supplies the only neutral base. Its identity segment
 * keeps the package's --card-tint depth ramp as an accent-only overlay. The
 * direct-child/data-kind shape is verified alongside the exact class fallback.
 */
${node} > :is(span:has(> span > [data-card-kind]),.d2hvtW_cardTop){
  background:color-mix(in srgb,var(--dsw-alias-state-business-primary) var(--card-tint,6%),transparent)!important;
}
${node} > :is([data-card-bar],.d2hvtW_cardBar){background-color:transparent!important}
/* Background images layer semantic feedback over the single neutral color.
 * Never touch borders, opacity, sizes, transforms or running-bar ::after.
 */
${node}:hover{background-image:linear-gradient(${hover},${hover})!important}
${workflow}{background-image:linear-gradient(${workflowTint},${workflowTint})!important}
${workflow}:hover{background-image:linear-gradient(${hover},${hover}),linear-gradient(${workflowTint},${workflowTint})!important}
${entry}:hover:not(:disabled){background-image:linear-gradient(${hover},${hover})!important}
/* Input geometry and native focus borders remain owned by the host. */
${scope} :is(.nArs4W_editorPathInput,.nArs4W_editorSearchInput,.nArs4W_explorerRenameInput)[data-sao-component],${scope} [data-files-navigator] div:has(>input[data-files-search])[data-sao-component]{border-radius:12px!important}
${scope} [data-files-search]{background:transparent!important}
/* Sticky chrome and only the overlapping native tree diffuse passing DOM text
 * once. Native push/fill geometry, resize edges and semantic rows stay intact. */
${scope} :is(.bdiHEa_head,.bdiHEa_scmHeader,.nArs4W_gitDiffTabHeader,[data-files-navigator][data-files-navigator-mode="overlay"])[data-sao-component]{backdrop-filter:var(--sao-component-filter,none)!important;-webkit-backdrop-filter:var(--sao-component-filter,none)!important}
${scope} ._4BEzFa_sidechatComposerInput{background:transparent!important}
/* Portaled details use the actual page backdrop. Keep fixed placement, resize
 * handles, content scroll and status colors; clear only the title/footer fill. */
[data-floating-window][data-sao-material]>:is(.ao083W_titleBar,.ao083W_footer){background:transparent!important}
/* Settings mark only their group. Graph statuses, destructive job controls,
 * editor/terminal/diff canvases and document pixels retain native semantics. */
`;
}
