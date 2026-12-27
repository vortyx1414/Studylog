import { useState } from 'react';
import { ROOM_PROFILES, type RoomId } from '../shared/types.ts';

interface RoomAvatarProps {
  roomId: RoomId;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<RoomAvatarProps['size']>, string> = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
};

export function RoomAvatar({ roomId, size = 'md' }: RoomAvatarProps) {
  const [failed, setFailed] = useState(false);
  const profile = ROOM_PROFILES[roomId];

  if (failed) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} rounded-full flex items-center justify-center font-display font-semibold shrink-0 border`}
        style={{
          backgroundColor: profile.accentSoftHex,
          color: profile.accentHex,
          borderColor: profile.accentBorderHex,
        }}
        aria-label={profile.name}
      >
        {profile.name.slice(0, 1)}
      </div>
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} rounded-full overflow-hidden shrink-0 border bg-surface`}
      style={{ borderColor: profile.accentBorderHex }}
    >
      <img
        src={profile.avatarUrl}
        alt={`${profile.name} emblem`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover scale-[1.42]"
      />
    </div>
  );
}
