import { beforeEach, describe, expect, it } from 'vitest';
import { INSTALL_PROMPT_COOLDOWN_MS } from '@/lib/pwa/install-prompt';
import { useA2hsPreferenceStore } from './a2hs-preference-store';

describe('a2hs-preference-store', () => {
  beforeEach(() => {
    localStorage.clear();
    useA2hsPreferenceStore.setState({
      skipInstallPrompt: false,
      snoozedUntil: null,
      installed: false,
    });
  });

  it('之後再說：冷卻到 7 天後', () => {
    useA2hsPreferenceStore.getState().snooze(1000);
    expect(useA2hsPreferenceStore.getState().snoozedUntil).toBe(
      1000 + INSTALL_PROMPT_COOLDOWN_MS,
    );
  });

  it('舊版只存了 skipInstallPrompt，讀回來後新欄位用預設值', async () => {
    localStorage.setItem(
      'a2hs-preference',
      JSON.stringify({ state: { skipInstallPrompt: true }, version: 0 }),
    );
    await useA2hsPreferenceStore.persist.rehydrate();
    const s = useA2hsPreferenceStore.getState();
    expect(s.skipInstallPrompt).toBe(true);
    expect(s.snoozedUntil).toBeNull();
    expect(s.installed).toBe(false);
  });

  it('冷卻與安裝狀態會寫入 localStorage', () => {
    useA2hsPreferenceStore.getState().snooze(0);
    useA2hsPreferenceStore.getState().markInstalled();
    const saved = JSON.parse(localStorage.getItem('a2hs-preference')!);
    expect(saved.state.snoozedUntil).toBe(INSTALL_PROMPT_COOLDOWN_MS);
    expect(saved.state.installed).toBe(true);
  });
});
