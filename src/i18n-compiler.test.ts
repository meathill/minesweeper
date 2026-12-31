import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { plainMessageCompiler } from './i18n-compiler.ts';

describe('plainMessageCompiler', () => {
  it('无占位符文本走快路径，原样保留管道符、公式与特殊符号', () => {
    const fn = plainMessageCompiler(
      '肉山扫雷 | 效率 = 10 × (1 − |a − b| / 0.5) @ 100%',
    );
    assert.equal(fn({}), '肉山扫雷 | 效率 = 10 × (1 − |a − b| / 0.5) @ 100%');
  });

  it('支持 ctx.named 与 ctx.values 两种命名插值，并保留非标识符花括号', () => {
    const fn = plainMessageCompiler('格子 ({x}, {y}) 剩余 {count} {} {a-b}');
    assert.equal(
      fn({ named: (k) => ({ x: 3, y: 5, count: 10 })[k] }),
      '格子 (3, 5) 剩余 10 {} {a-b}',
    );
    assert.equal(
      fn({ values: { x: 1, y: 9, count: 0 } }),
      '格子 (1, 9) 剩余 0 {} {a-b}',
    );
  });

  it('参数值为 0、false、空串时正常渲染，仅 null/undefined 回退原占位符', () => {
    const fn = plainMessageCompiler(
      'zero={zero} empty={empty} bool={bool} missing={missing} nil={nil}',
    );
    assert.equal(
      fn({
        values: { zero: 0, empty: '', bool: false, nil: null },
      }),
      'zero=0 empty= bool=false missing={missing} nil={nil}',
    );
  });

  it('非字符串输入安全兜底为空串或字符串化', () => {
    assert.equal(plainMessageCompiler(null)({}), '');
    assert.equal(plainMessageCompiler(undefined)({}), '');
    assert.equal(plainMessageCompiler(42)({}), '42');
  });
});
