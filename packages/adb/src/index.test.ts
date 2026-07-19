import { describe, expect, it, vi } from 'vitest';
import { AdbAdapter, parseAdbDevices } from './index';

describe('ADB parsing and command construction', () => {
  it('preserves offline and unauthorized device states', () => {
    expect(
      parseAdbDevices(
        'List of devices attached\nemulator-5554 device product:sdk model:Pixel_8 transport_id:1\nABC unauthorized\nDEF offline\n',
      ),
    ).toEqual([
      {
        id: 'emulator-5554',
        state: 'device',
        model: 'Pixel_8',
        product: 'sdk',
        transportId: '1',
      },
      { id: 'ABC', state: 'unauthorized', model: null, product: null, transportId: null },
      { id: 'DEF', state: 'offline', model: null, product: null, transportId: null },
    ]);
  });

  it('uses direct executable invocation with an argument array', async () => {
    const run = vi.fn().mockResolvedValue({
      ok: true,
      value: {
        id: 'fake',
        pid: 1,
        exitCode: 0,
        signal: null,
        stdout: 'List of devices attached\nemulator-5554 device\n',
        stderr: '',
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        timedOut: false,
      },
    });
    const adapter = new AdbAdapter({ run });
    await adapter.listDevices();
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ executable: 'adb', args: ['devices', '-l'] }),
    );
  });
});
