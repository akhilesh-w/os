export interface Track {
  title: string;
  artist: string;
  album: string;
  src: string;
  cover?: string;
}

interface AlbumGroup {
  item: string;
  album: string;
  artist: string;
  /** [title, archive.org filename, artist override] */
  tracks: [string, string, string?][];
}

/**
 * Shared music library — used by the iPod app and the Finder Music folder.
 * Everything is Creative-Commons licensed, streamed from archive.org (which
 * supports HTTP range requests, so scrubbing seeks instantly):
 *   - ProleteR — CC BY-NC-ND (Curses From Past Times, Feeding The Lions, Rookie EP)
 *   - Broke For Free — CC BY (Slam Funk, Directionless EP)
 * Drop your own MP3s into public/audio/ and reference them as
 * src: '/audio/yourtrack.mp3' — but only ship tracks you have the rights to.
 */
const ALBUMS: AlbumGroup[] = [
  {
    item: 'DWK123',
    album: 'Curses From Past Times',
    artist: 'ProleteR',
    tracks: [
      ['April Showers', 'ProleteR_-_01_-_April_Showers.mp3'],
      ['A Million Dollar', 'ProleteR_-_04_-_A_Million_Dollar.mp3'],
      ['Muhammad Ali', 'ProleteR_-_07_-_Muhammad_Ali.mp3'],
      ['May Flowers', 'ProleteR_-_09_-_May_Flowers_feat._Taskrok.mp3', 'ProleteR feat. Taskrok'],
      ['Faidherbe Square', 'ProleteR_-_10_-_Faidherbe_Square_feat._Mister_Colfer_and_DJ_Crabees.mp3'],
    ],
  },
  {
    item: 'DWK226',
    album: 'Feeding The Lions',
    artist: 'ProleteR',
    tracks: [
      ["It Don't Mean A Thing", 'ProleteR_-_01_-_It_Dont_Mean_A_Thing.mp3'],
      ["Valentine's Day", 'ProleteR_-_02_-_Valentines_Day.mp3'],
      ['Nothing At All', 'ProleteR_-_04_-_Nothing_At_All.mp3'],
      ['Memories', 'ProleteR_-_06_-_Memories.mp3'],
      ['Street Boyz', 'ProleteR_-_08_-_Street_Boyz.mp3'],
    ],
  },
  {
    item: 'jamendo-141402',
    album: 'Rookie EP',
    artist: 'ProleteR',
    tracks: [
      ['By the River', '01-1174094-ProleteR-By the River.mp3'],
      ['No Place I Can Go', '02-1174095-ProleteR-No Place I Can Go.mp3'],
      ['Not Afraid', '03-1174096-ProleteR-Not Afraid.mp3'],
      ['My Melancholy Baby', '06-1174098-ProleteR-My Melancholy Baby.mp3'],
      ['Stereosun', '07-1174100-ProleteR-Stereosun.mp3'],
    ],
  },
  {
    item: 'Slam_Funk-7603',
    album: 'Slam Funk',
    artist: 'Broke For Free',
    tracks: [
      ['Nothing Like Captain Crunch', 'Broke_For_Free_-_01_-_Nothing_Like_Captain_Crunch.mp3'],
      ['The Great', 'Broke_For_Free_-_03_-_The_Great.mp3'],
      ['Caught In The Beat', 'Broke_For_Free_-_04_-_Caught_In_The_Beat.mp3'],
      ['Hella', 'Broke_For_Free_-_05_-_Hella.mp3'],
      ['Living In Reverse', 'Broke_For_Free_-_08_-_Living_In_Reverse.mp3'],
    ],
  },
  {
    item: 'Directionless_EP-8295',
    album: 'Directionless EP',
    artist: 'Broke For Free',
    tracks: [
      ['Night Owl', 'Broke_For_Free_-_01_-_Night_Owl.mp3'],
      ['My Always Mood', 'Broke_For_Free_-_02_-_My_Always_Mood.mp3'],
      ['Day Bird', 'Broke_For_Free_-_03_-_Day_Bird.mp3'],
      ['My Luck', 'Broke_For_Free_-_04_-_My_Luck.mp3'],
      ['Mells Parade', 'Broke_For_Free_-_05_-_Mells_Parade.mp3'],
    ],
  },
];

export const PLAYLIST: Track[] = ALBUMS.flatMap(({ item, album, artist, tracks }) =>
  tracks.map(([title, file, artistOverride]) => ({
    title,
    artist: artistOverride ?? artist,
    album,
    src: `https://archive.org/download/${item}/${encodeURIComponent(file)}`,
    cover: `https://archive.org/services/img/${item}`,
  })),
);

/** Unique albums in playlist order, each with its cover and artist — feeds Cover Flow. */
export interface AlbumInfo {
  name: string;
  artist: string;
  cover?: string;
}

export const ALBUM_LIST: AlbumInfo[] = PLAYLIST.reduce<AlbumInfo[]>((acc, t) => {
  if (!acc.some(a => a.name === t.album)) {
    acc.push({ name: t.album, artist: t.artist.split(' feat.')[0], cover: t.cover });
  }
  return acc;
}, []);
