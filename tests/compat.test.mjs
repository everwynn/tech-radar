import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STATUS_LABELS,
  JDK_STATUS_LABELS,
  LEVEL_ORDER,
  validateCompat,
  parseSelection,
  buildSearch,
  jdkSupport,
  jdkConflict,
  buildPomSnippet,
  migrationMatches,
  sortMigrations,
} from '../src/lib/compat.mjs';

const fixture = {
  updatedAt: '2026-11-18',
  changelog: [{ date: '2026-11-18', note: '初始版本' }],
  jdkOptions: ['8', '17', '25'],
  bootLines: [
    {
      id: '2.7',
      label: 'Boot 2.7',
      jdkMin: 8,
      jdkMax: 21,
      jdkSupported: { '8': 'ok', '17': 'ok', '25': 'no' },
      jdkNote: 'Java 8–21',
      jdkSource: { label: '系统要求', url: 'https://example.com/2.7', checkedAt: '2026-11-18' },
      eolCycle: '2.7',
    },
    {
      id: '4.x',
      label: 'Boot 4.x',
      jdkMin: 17,
      jdkMax: 27,
      jdkSupported: { '8': 'no', '17': 'ok', '25': 'ok' },
      jdkNote: 'Java 17–27',
      jdkSource: { label: '系统要求', url: 'https://example.com/4.2', checkedAt: '2026-11-18' },
      eolCycle: '4.1',
    },
  ],
  libraries: [
    {
      id: 'lombok',
      name: 'Lombok',
      homepage: 'https://projectlombok.org',
      sources: [{ label: 'Changelog', url: 'https://projectlombok.org/changelog', checkedAt: '2026-11-18' }],
      deps: [{ groupId: 'org.projectlombok', artifactId: 'lombok', managed: true, optional: true }],
      cells: {
        '2.7': { status: 'ok', detail: '1.18.30' },
        '4.x': { status: 'unknown', detail: '待核实' },
      },
    },
  ],
  migrations: [
    { title: 'A', level: 'medium', appliesTo: ['4.x'], detail: 'd' },
    { title: 'B', level: 'high', appliesTo: ['2.7', '4.x'], detail: 'd' },
  ],
};

test('fixture 校验通过', () => {
  assert.deepEqual(validateCompat(fixture), []);
});

test('缺格与多余格都会被报出', () => {
  const broken = structuredClone(fixture);
  delete broken.libraries[0].cells['2.7'];
  broken.libraries[0].cells['9.x'] = { status: 'ok', detail: 'x' };
  const errors = validateCompat(broken);
  assert.ok(errors.some((e) => e.includes('缺少')));
  assert.ok(errors.some((e) => e.includes('未知版本线')));
});

test('非法 status 与空 detail 被报出', () => {
  const broken = structuredClone(fixture);
  broken.libraries[0].cells['2.7'] = { status: 'good', detail: ' ' };
  const errors = validateCompat(broken);
  assert.ok(errors.some((e) => e.includes('status')));
  assert.ok(errors.some((e) => e.includes('detail')));
});

test('appliesTo 引用不存在的版本线', () => {
  const broken = structuredClone(fixture);
  broken.migrations[0].appliesTo = ['9.x'];
  assert.ok(validateCompat(broken).some((e) => e.includes('appliesTo')));
});

test('sources 为空与 jdkMin 非整数被报出', () => {
  const broken = structuredClone(fixture);
  broken.libraries[0].sources = [];
  broken.bootLines[1].jdkMin = '17';
  const errors = validateCompat(broken);
  assert.ok(errors.some((e) => e.includes('sources')));
  assert.ok(errors.some((e) => e.includes('jdkMin')));
});

test('jdkSupported 缺项、未知 JDK 与非法状态被报出', () => {
  const broken = structuredClone(fixture);
  delete broken.bootLines[0].jdkSupported['8'];
  broken.bootLines[0].jdkSupported['99'] = 'ok';
  broken.bootLines[1].jdkSupported['17'] = 'yes';
  const errors = validateCompat(broken);
  assert.ok(errors.some((e) => e.includes('缺少 JDK 8')));
  assert.ok(errors.some((e) => e.includes('未知 JDK 选项：99')));
  assert.ok(errors.some((e) => e.includes('状态非法')));
});

test('jdkMax 与 jdkSource 缺失被报出', () => {
  const broken = structuredClone(fixture);
  delete broken.bootLines[0].jdkMax;
  delete broken.bootLines[1].jdkSource;
  const errors = validateCompat(broken);
  assert.ok(errors.some((e) => e.includes('jdkMax')));
  assert.ok(errors.some((e) => e.includes('jdkSource')));
});

test('deps 非托管缺版本与非法 scope 被报出', () => {
  const broken = structuredClone(fixture);
  broken.libraries[0].deps = [{ groupId: 'g', artifactId: 'x' }];
  broken.libraries[0].cells['2.7'].deps = [
    { groupId: 'g', artifactId: 'y', version: '1', scope: 'weird' },
  ];
  const errors = validateCompat(broken);
  assert.ok(errors.some((e) => e.includes('非托管依赖缺少 version')));
  assert.ok(errors.some((e) => e.includes('scope 非法')));
});

test('changelog 为空、日期非法与缺少说明被报出', () => {
  const empty = structuredClone(fixture);
  empty.changelog = [];
  assert.ok(validateCompat(empty).some((e) => e.includes('changelog 为空')));

  const broken = structuredClone(fixture);
  broken.changelog = [
    { date: '2026/11/18', note: 'x' },
    { date: '2026-11-17', note: ' ' },
  ];
  const errors = validateCompat(broken);
  assert.ok(errors.some((e) => e.includes('合法日期')));
  assert.ok(errors.some((e) => e.includes('缺少说明')));
});

test('changelog 未按日期倒序被报出', () => {
  const broken = structuredClone(fixture);
  broken.changelog = [
    { date: '2026-11-17', note: '旧' },
    { date: '2026-11-18', note: '新' },
  ];
  assert.ok(validateCompat(broken).some((e) => e.includes('倒序')));
});

test('parseSelection 只接受合法值', () => {
  assert.deepEqual(parseSelection('?jdk=17&boot=4.x', fixture), { jdk: '17', boot: '4.x' });
  assert.deepEqual(parseSelection('?jdk=99&boot=9.x', fixture), { jdk: null, boot: null });
  assert.deepEqual(parseSelection('', fixture), { jdk: null, boot: null });
});

test('buildSearch 跳过空值且参数顺序固定', () => {
  assert.equal(buildSearch({ jdk: '17', boot: '4.x' }), '?jdk=17&boot=4.x');
  assert.equal(buildSearch({ jdk: null, boot: '4.x' }), '?boot=4.x');
  assert.equal(buildSearch({}), '');
});

test('jdkSupport 读取逐格状态，未知选项归 unknown', () => {
  assert.equal(jdkSupport(fixture.bootLines[0], '8'), 'ok');
  assert.equal(jdkSupport(fixture.bootLines[0], '25'), 'no');
  assert.equal(jdkSupport(fixture.bootLines[1], '11'), 'unknown');
  assert.equal(jdkSupport(fixture.bootLines[1], null), 'unknown');
});

test('jdkConflict：低于下限与超出上限都报出', () => {
  assert.equal(jdkConflict(fixture.bootLines[1], '8'), '需要 JDK 17+');
  assert.equal(jdkConflict(fixture.bootLines[1], '17'), null);
  assert.equal(jdkConflict(fixture.bootLines[1], '25'), null);
  assert.equal(jdkConflict(fixture.bootLines[0], '8'), null);
  assert.equal(jdkConflict(fixture.bootLines[0], '25'), '官方支持到 JDK 21');
  assert.equal(jdkConflict(fixture.bootLines[0], null), null);
});

const pomLibraries = [
  {
    id: 'a',
    name: 'A',
    cells: { line: { status: 'ok', deps: [{ groupId: 'g', artifactId: 'a', version: '1.0' }] } },
  },
  {
    id: 'b',
    name: 'B',
    deps: [{ groupId: 'g', artifactId: 'b', managed: true, scope: 'runtime' }],
    cells: { line: { status: 'ok' } },
  },
  { id: 'c', name: 'C', cells: { line: { status: 'unknown', detail: 'x' } } },
  {
    id: 'd',
    name: 'D',
    cells: {
      line: { status: 'partial', deps: [{ groupId: 'g', artifactId: 'd', version: '2.0', scope: 'runtime' }] },
    },
  },
];

test('buildPomSnippet：托管不写版本、scope/optional 保留', () => {
  const { xml, notes } = buildPomSnippet({
    libraries: pomLibraries,
    lineId: 'line',
    selectedIds: ['a', 'b'],
    lineLabel: 'Boot line',
  });
  assert.ok(xml.startsWith('<!-- Boot line -->'));
  assert.ok(xml.includes('<artifactId>a</artifactId>'));
  assert.ok(xml.includes('<version>1.0</version>'));
  const bBlock = xml.split('<dependency>').find((block) => block.includes('>b<'));
  assert.ok(bBlock && !bBlock.includes('<version>'));
  assert.ok(bBlock.includes('<scope>runtime</scope>'));
  assert.ok(notes.some((note) => note.includes('由 Spring Boot 托管')));
});

test('buildPomSnippet：未核实与有条件可用只输出注释', () => {
  const { xml, notes } = buildPomSnippet({
    libraries: pomLibraries,
    lineId: 'line',
    selectedIds: ['c', 'd'],
  });
  assert.ok(xml.includes('<!-- C：未核实，未生成依赖 -->'));
  assert.ok(xml.includes('<!-- D：有条件可用，请核对矩阵详情 -->'));
  assert.ok(xml.includes('<version>2.0</version>'));
  assert.ok(notes.some((note) => note.includes('C：未核实')));
});

test('buildPomSnippet：只输出勾选的库，未选为空提示', () => {
  const only = buildPomSnippet({ libraries: pomLibraries, lineId: 'line', selectedIds: ['a'] });
  assert.ok(only.xml.includes('<artifactId>a</artifactId>'));
  assert.ok(!only.xml.includes('<artifactId>b</artifactId>'));
  assert.equal(buildPomSnippet({ libraries: pomLibraries, lineId: 'line', selectedIds: [] }).xml, '<!-- 未选择依赖 -->');
});

test('migrationMatches：未选择时全部可见', () => {
  assert.equal(migrationMatches(fixture.migrations[0], null), true);
  assert.equal(migrationMatches(fixture.migrations[0], '2.7'), false);
  assert.equal(migrationMatches(fixture.migrations[0], '4.x'), true);
});

test('sortMigrations 按 high→medium→low 且稳定', () => {
  const sorted = sortMigrations(fixture.migrations);
  assert.deepEqual(sorted.map((m) => m.title), ['B', 'A']);
  assert.equal(LEVEL_ORDER.high, 0);
});

test('STATUS_LABELS 覆盖四个枚举', () => {
  assert.deepEqual(Object.keys(STATUS_LABELS).sort(), ['no', 'ok', 'partial', 'unknown']);
});

test('JDK_STATUS_LABELS 覆盖四个枚举', () => {
  assert.deepEqual(Object.keys(JDK_STATUS_LABELS).sort(), ['no', 'ok', 'partial', 'unknown']);
});

const real = JSON.parse(readFileSync(new URL('../data/compat.json', import.meta.url), 'utf8'));

test('真实数据通过完整性校验', () => {
  assert.deepEqual(validateCompat(real), []);
});

test('真实数据的变更记录按日期倒序且说明不为空', () => {
  assert.ok(Array.isArray(real.changelog) && real.changelog.length > 0);
  const dates = real.changelog.map((entry) => entry.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
  assert.ok(real.changelog.every((entry) => entry.note.trim().length > 0));
});

test('矩阵为 5 条版本线 × 5 个库 = 25 格', () => {
  assert.equal(real.bootLines.length, 5);
  assert.equal(real.libraries.length, 5);
  for (const library of real.libraries) {
    assert.equal(Object.keys(library.cells).length, 5);
  }
});

test('迁移警告排序后等级不倒退', () => {
  const levels = sortMigrations(real.migrations).map((m) => m.level);
  assert.ok(levels.every((level, index) => index === 0 || LEVEL_ORDER[levels[index - 1]] <= LEVEL_ORDER[level]));
});

test('每条版本线的 JDK 支持表覆盖全部选项', () => {
  for (const line of real.bootLines) {
    assert.deepEqual(Object.keys(line.jdkSupported).sort(), [...real.jdkOptions].sort());
  }
});

test('真实数据生成的 pom 片段：主坐标齐全且托管依赖不写版本', () => {
  const { xml } = buildPomSnippet({
    libraries: real.libraries,
    lineId: '3.4-3.5',
    selectedIds: real.libraries.map((library) => library.id),
    lineLabel: 'Spring Boot 3.4–3.5',
  });
  assert.ok(xml.includes('<artifactId>mybatis-plus-spring-boot3-starter</artifactId>'));
  assert.ok(xml.includes('<artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>'));
  assert.ok(xml.includes('<artifactId>jjwt-impl</artifactId>'));
  const mysqlBlock = xml.split('<dependency>').find((block) => block.includes('mysql-connector-j'));
  assert.ok(mysqlBlock && !mysqlBlock.includes('<version>'));
  const lombokBlock = xml.split('<dependency>').find((block) => block.includes('>lombok<'));
  assert.ok(lombokBlock && !lombokBlock.includes('<version>'));
  assert.ok(lombokBlock.includes('<optional>true</optional>'));
});
