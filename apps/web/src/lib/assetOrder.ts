import type { AssetItem } from '../types';

const DISPLAY_PRIORITY: Record<AssetItem['status'], number> = {
  error: 0,
  processing: 1,
  compressing: 2,
  queued: 3,
  done: 4,
  unsupported: 5,
};

export function sortAssetsFailedFirst(assets: AssetItem[]): AssetItem[] {
  return [...assets].sort((a, b) => DISPLAY_PRIORITY[a.status] - DISPLAY_PRIORITY[b.status]);
}
