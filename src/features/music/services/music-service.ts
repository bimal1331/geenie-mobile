import { apiGet } from '@/services/api/client';

import { MusicCategory } from '@/features/music/types';

export async function listMusicCategories(): Promise<MusicCategory[]> {
  const response = await apiGet<{ categories: MusicCategory[] }>('/api/mobile/music');
  return response.categories;
}

export async function getMusicAudioUrl(trackId: string): Promise<string> {
  const response = await apiGet<{ audioUrl: string }>(
    `/api/mobile/music/${encodeURIComponent(trackId)}/audio`,
  );

  return response.audioUrl;
}
