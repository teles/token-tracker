import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { isRealIsoDate, plannedShape } from '../../mcp/src/register';

const plannedSchema = z.object(plannedShape);

describe('posso_gastar_hoje input schema', () => {
  it('accepts real calendar dates', () => {
    const result = plannedSchema.safeParse({ datas: ['2027-01-01', '2028-02-29'] });
    expect(result.success).toBe(true);
  });

  it('rejects a date that does not exist with a clear message', () => {
    const result = plannedSchema.safeParse({ datas: ['2027-13-45'] });
    expect(result.success).toBe(false);
    const messages = result.error!.issues.map((issue) => issue.message).join(' ');
    expect(messages).toContain('Data inexistente');
    expect(messages).toContain('2027-13-45');
  });

  it('rejects day overflow and non-leap February 29', () => {
    expect(plannedSchema.safeParse({ datas: ['2027-02-30'] }).success).toBe(false);
    expect(plannedSchema.safeParse({ datas: ['2027-02-29'] }).success).toBe(false);
    expect(plannedSchema.safeParse({ datas: ['2027-04-31'] }).success).toBe(false);
  });

  it('still rejects a malformed date with the format message', () => {
    const result = plannedSchema.safeParse({ datas: ['01/01/2027'] });
    expect(result.success).toBe(false);
    expect(result.error!.issues[0].message).toContain('AAAA-MM-DD');
  });

  it('checks calendar validity in isRealIsoDate', () => {
    expect(isRealIsoDate('2027-12-31')).toBe(true);
    expect(isRealIsoDate('2027-00-10')).toBe(false);
    expect(isRealIsoDate('2027-1-1')).toBe(false);
  });
});
