/** @type {Record<string, string>} */
export const STATUS_LABELS = {
  ok: '可用',
  partial: '有条件可用',
  no: '不兼容',
  unknown: '未核实',
};

/** @type {Record<string, string>} */
export const JDK_STATUS_LABELS = {
  ok: '支持',
  partial: '部分支持',
  no: '不支持',
  unknown: '未核实',
};

/** @type {Record<string, string>} */
export const LEVEL_LABELS = { high: '阻断', medium: '需改配置', low: '提示' };

/** @type {Record<string, number>} */
export const LEVEL_ORDER = { high: 0, medium: 1, low: 2 };

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

const DEP_SCOPES = new Set(['compile', 'runtime', 'provided', 'test']);

// 数据完整性的唯一口径：测试与页面文案都从这里来，避免两处各写一遍。
export function validateCompat(data) {
  const errors = [];
  if (!data || typeof data !== 'object') return ['数据不是对象'];
  if (!isNonEmptyString(data.updatedAt)) errors.push('updatedAt 缺失');
  const jdkOptionList = Array.isArray(data.jdkOptions) ? data.jdkOptions : [];
  if (!jdkOptionList.length) errors.push('jdkOptions 为空');

  const lines = Array.isArray(data.bootLines) ? data.bootLines : [];
  if (!lines.length) errors.push('bootLines 为空');
  const lineIds = new Set();
  for (const line of lines) {
    if (!isNonEmptyString(line.id)) {
      errors.push('bootLines 存在缺少 id 的条目');
      continue;
    }
    if (lineIds.has(line.id)) errors.push(`版本线 id 重复：${line.id}`);
    lineIds.add(line.id);
    if (!Number.isInteger(line.jdkMin)) errors.push(`版本线 ${line.id} 的 jdkMin 不是整数`);
    if (!Number.isInteger(line.jdkMax)) errors.push(`版本线 ${line.id} 的 jdkMax 不是整数`);
    if (Number.isInteger(line.jdkMin) && Number.isInteger(line.jdkMax) && line.jdkMax < line.jdkMin) {
      errors.push(`版本线 ${line.id} 的 jdkMax 小于 jdkMin`);
    }
    if (!isNonEmptyString(line.eolCycle)) errors.push(`版本线 ${line.id} 缺少 eolCycle`);
    if (!isNonEmptyString(line.jdkNote)) errors.push(`版本线 ${line.id} 缺少 jdkNote`);
    const supported = line.jdkSupported && typeof line.jdkSupported === 'object' ? line.jdkSupported : null;
    if (!supported) {
      errors.push(`版本线 ${line.id} 缺少 jdkSupported`);
    } else {
      for (const jdk of jdkOptionList) {
        if (!(jdk in supported)) errors.push(`版本线 ${line.id} 缺少 JDK ${jdk} 的支持状态`);
        else if (!Object.hasOwn(JDK_STATUS_LABELS, supported[jdk])) {
          errors.push(`版本线 ${line.id} 的 JDK ${jdk} 状态非法：${supported[jdk]}`);
        }
      }
      for (const key of Object.keys(supported)) {
        if (!jdkOptionList.includes(key)) errors.push(`版本线 ${line.id} 存在未知 JDK 选项：${key}`);
      }
    }
    const jdkSource = line.jdkSource;
    if (!jdkSource || typeof jdkSource !== 'object') {
      errors.push(`版本线 ${line.id} 缺少 jdkSource`);
    } else {
      if (!isNonEmptyString(jdkSource.label)) errors.push(`版本线 ${line.id} 的 jdkSource 缺少 label`);
      if (!isNonEmptyString(jdkSource.url) || !jdkSource.url.startsWith('https://')) {
        errors.push(`版本线 ${line.id} 的 jdkSource.url 必须是 https:// 链接`);
      }
      if (!isNonEmptyString(jdkSource.checkedAt)) errors.push(`版本线 ${line.id} 的 jdkSource 缺少 checkedAt`);
    }
  }

  const checkDeps = (deps, owner) => {
    if (deps === undefined) return;
    if (!Array.isArray(deps) || deps.length === 0) {
      errors.push(`${owner} 的 deps 必须是非空数组`);
      return;
    }
    for (const dep of deps) {
      if (!isNonEmptyString(dep?.groupId) || !isNonEmptyString(dep?.artifactId)) {
        errors.push(`${owner} 的依赖缺少 groupId 或 artifactId`);
        continue;
      }
      if (dep.managed !== true && !isNonEmptyString(dep.version)) {
        errors.push(`${owner} 的 ${dep.artifactId} 非托管依赖缺少 version`);
      }
      if (dep.scope !== undefined && !DEP_SCOPES.has(dep.scope)) {
        errors.push(`${owner} 的 ${dep.artifactId} scope 非法：${dep.scope}`);
      }
      if (dep.optional !== undefined && typeof dep.optional !== 'boolean') {
        errors.push(`${owner} 的 ${dep.artifactId} optional 必须是布尔值`);
      }
    }
  };

  const libraries = Array.isArray(data.libraries) ? data.libraries : [];
  if (!libraries.length) errors.push('libraries 为空');
  const libIds = new Set();
  for (const library of libraries) {
    if (!isNonEmptyString(library.id)) {
      errors.push('libraries 存在缺少 id 的条目');
      continue;
    }
    if (libIds.has(library.id)) errors.push(`库 id 重复：${library.id}`);
    libIds.add(library.id);
    if (!isNonEmptyString(library.name)) errors.push(`库 ${library.id} 缺少 name`);
    if (!isNonEmptyString(library.homepage) || !library.homepage.startsWith('https://')) {
      errors.push(`库 ${library.id} 的 homepage 必须是 https:// 链接`);
    }
    checkDeps(library.deps, `库 ${library.id}`);
    const sources = Array.isArray(library.sources) ? library.sources : [];
    if (!sources.length) errors.push(`库 ${library.id} 的 sources 为空`);
    for (const source of sources) {
      if (!isNonEmptyString(source.url) || !isNonEmptyString(source.checkedAt)) {
        errors.push(`库 ${library.id} 的 source 缺少 url 或 checkedAt`);
      }
    }
    const cells = library.cells && typeof library.cells === 'object' ? library.cells : {};
    for (const lineId of lineIds) {
      const cell = cells[lineId];
      if (!cell) {
        errors.push(`库 ${library.id} 缺少 ${lineId} 的格子`);
        continue;
      }
      if (!(cell.status in STATUS_LABELS)) {
        errors.push(`库 ${library.id} 的 ${lineId} 单元格 status 非法：${cell.status}`);
      }
      if (!isNonEmptyString(cell.detail)) errors.push(`库 ${library.id} 的 ${lineId} 单元格 detail 为空`);
      checkDeps(cell.deps, `库 ${library.id} 的 ${lineId} 单元格`);
    }
    for (const key of Object.keys(cells)) {
      if (!lineIds.has(key)) errors.push(`库 ${library.id} 存在未知版本线的格子：${key}`);
    }
  }

  const migrations = Array.isArray(data.migrations) ? data.migrations : [];
  for (const migration of migrations) {
    if (!isNonEmptyString(migration.title)) errors.push('迁移警告缺少 title');
    if (!(migration.level in LEVEL_ORDER)) errors.push(`迁移警告等级非法：${migration.title}`);
    if (!isNonEmptyString(migration.detail)) errors.push(`迁移警告 detail 为空：${migration.title}`);
    const applies = Array.isArray(migration.appliesTo) ? migration.appliesTo : [];
    for (const lineId of applies) {
      if (!lineIds.has(lineId)) errors.push(`迁移警告 ${migration.title} 的 appliesTo 引用未知版本线：${lineId}`);
    }
  }

  // 变更记录按日期倒序，页面直接渲染；非法日期比“旧内容看不到”更难排查，必须拦在测试里。
  const changelog = Array.isArray(data.changelog) ? data.changelog : [];
  if (!changelog.length) errors.push('changelog 为空');
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  let previousDate = null;
  for (const entry of changelog) {
    if (!isNonEmptyString(entry?.date) || !DATE_RE.test(entry.date)) {
      errors.push('变更记录缺少合法日期（YYYY-MM-DD）');
      continue;
    }
    if (!isNonEmptyString(entry.note)) errors.push(`变更记录 ${entry.date} 缺少说明`);
    if (previousDate && entry.date > previousDate) errors.push('变更记录需按日期倒序排列');
    previousDate = entry.date;
  }

  return errors;
}

// URL 参数还原：非法值静默归 null，页面回到「未选择」状态。
export function parseSelection(search, data) {
  const params = new URLSearchParams(search ?? '');
  const jdk = params.get('jdk');
  const boot = params.get('boot');
  const jdkOptions = Array.isArray(data?.jdkOptions) ? data.jdkOptions : [];
  const lineIds = Array.isArray(data?.bootLines) ? data.bootLines.map((line) => line.id) : [];
  return {
    jdk: jdk && jdkOptions.includes(jdk) ? jdk : null,
    boot: boot && lineIds.includes(boot) ? boot : null,
  };
}

// 参数顺序固定为 jdk → boot，保证同一选择生成的链接唯一。
export function buildSearch(selection) {
  const params = new URLSearchParams();
  if (selection?.jdk) params.set('jdk', selection.jdk);
  if (selection?.boot) params.set('boot', selection.boot);
  const search = params.toString();
  return search ? `?${search}` : '';
}

// 逐格状态：数据里没有的 JDK 选项一律按「未核实」处理，不猜结论。
export function jdkSupport(line, jdk) {
  if (jdk == null || jdk === '') return 'unknown';
  const status = line?.jdkSupported?.[String(jdk)];
  return Object.hasOwn(JDK_STATUS_LABELS, status) ? status : 'unknown';
}

// 低于下限是硬冲突；数据里明确标 no 的过新 JDK 也算冲突，并给出官方上限。
export function jdkConflict(line, jdk) {
  if (jdk == null || jdk === '') return null;
  const value = Number(jdk);
  if (!Number.isFinite(value)) return null;
  if (Number.isInteger(line?.jdkMin) && value < line.jdkMin) return `需要 JDK ${line.jdkMin}+`;
  if (jdkSupport(line, jdk) === 'no') {
    return Number.isInteger(line?.jdkMax) ? `官方支持到 JDK ${line.jdkMax}` : '超出官方支持范围';
  }
  return null;
}

// 生成可粘贴进 <dependencies> 的片段：托管依赖不写版本，未核实/不兼容只留注释。
export function buildPomSnippet({ libraries, lineId, selectedIds, lineLabel }) {
  const xml = [];
  const notes = [];
  const libs = Array.isArray(libraries) ? libraries : [];
  const selected = Array.isArray(selectedIds) && selectedIds.length
    ? libs.filter((library) => selectedIds.includes(library.id))
    : [];
  if (!selected.length) return { xml: '<!-- 未选择依赖 -->', notes };

  if (isNonEmptyString(lineLabel)) xml.push(`<!-- ${lineLabel} -->`);
  let count = 0;

  for (const library of selected) {
    const label = isNonEmptyString(library.name) ? library.name : library.id;
    const cell = library.cells?.[lineId];
    if (!cell) {
      notes.push(`${label}：缺少 ${lineId} 的兼容数据，已跳过`);
      xml.push(`<!-- ${label}：缺少该版本线数据，未生成依赖 -->`);
      continue;
    }
    if (cell.status === 'unknown' || cell.status === 'no') {
      const reason = cell.status === 'no' ? '不兼容' : '未核实';
      notes.push(`${label}：${reason}，只输出注释提醒`);
      xml.push(`<!-- ${label}：${reason}，未生成依赖 -->`);
      continue;
    }

    const deps = Array.isArray(cell.deps) ? cell.deps : Array.isArray(library.deps) ? library.deps : [];
    if (!deps.length) {
      notes.push(`${label}：没有可生成的依赖坐标`);
      xml.push(`<!-- ${label}：缺少依赖坐标 -->`);
      continue;
    }
    if (cell.status === 'partial') {
      notes.push(`${label}：有条件可用，使用前核对矩阵详情`);
      xml.push(`<!-- ${label}：有条件可用，请核对矩阵详情 -->`);
    }

    for (const dep of deps) {
      count += 1;
      const indent = '    ';
      const block = [`${indent}<dependency>`];
      block.push(`${indent}    <groupId>${dep.groupId}</groupId>`);
      block.push(`${indent}    <artifactId>${dep.artifactId}</artifactId>`);
      if (dep.managed === true) {
        notes.push(`${label}：${dep.artifactId} 由 Spring Boot 托管，不写 version`);
      } else if (isNonEmptyString(dep.version)) {
        block.push(`${indent}    <version>${dep.version}</version>`);
      }
      if (isNonEmptyString(dep.scope)) block.push(`${indent}    <scope>${dep.scope}</scope>`);
      if (dep.optional === true) block.push(`${indent}    <optional>true</optional>`);
      block.push(`${indent}</dependency>`);
      xml.push(block.join('\n'));
    }
  }

  if (!count) notes.push('所选库都没有可生成的依赖，片段里只有注释');
  return { xml: xml.join('\n'), notes };
}

export function migrationMatches(migration, bootId) {
  if (!bootId) return true;
  return Array.isArray(migration?.appliesTo) && migration.appliesTo.includes(bootId);
}

export function sortMigrations(list) {
  return [...(list ?? [])].sort(
    (a, b) => (LEVEL_ORDER[a?.level] ?? 9) - (LEVEL_ORDER[b?.level] ?? 9),
  );
}
