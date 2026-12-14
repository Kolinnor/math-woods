export type FriendsMenuSort = "recent" | "alphabetical";

export type FriendsMenuPreferences = {
  showOffline: boolean;
  sort: FriendsMenuSort;
};

export type FriendsMenuPreferenceFriend = {
  lastSeenAt: string | null;
  name: string;
  online: boolean;
  unreadCount: number;
  username: string;
};

export const FRIENDS_MENU_PREFERENCES_STORAGE_KEY = "math-woods:friends-menu-preferences:v1";

export const DEFAULT_FRIENDS_MENU_PREFERENCES: FriendsMenuPreferences = {
  showOffline: true,
  sort: "recent"
};

export function parseFriendsMenuPreferences(raw: string | null): FriendsMenuPreferences {
  if (!raw) return { ...DEFAULT_FRIENDS_MENU_PREFERENCES };

  try {
    const value = JSON.parse(raw) as Partial<FriendsMenuPreferences> | null;
    return {
      showOffline: typeof value?.showOffline === "boolean"
        ? value.showOffline
        : DEFAULT_FRIENDS_MENU_PREFERENCES.showOffline,
      sort: value?.sort === "alphabetical" || value?.sort === "recent"
        ? value.sort
        : DEFAULT_FRIENDS_MENU_PREFERENCES.sort
    };
  } catch {
    return { ...DEFAULT_FRIENDS_MENU_PREFERENCES };
  }
}

// The localStorage getter itself can throw when browser storage is blocked.
export function readFriendsMenuPreferences(storage: () => Pick<Storage, "getItem">) {
  try {
    return parseFriendsMenuPreferences(storage().getItem(FRIENDS_MENU_PREFERENCES_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_FRIENDS_MENU_PREFERENCES };
  }
}

export function writeFriendsMenuPreferences(storage: () => Pick<Storage, "setItem">, preferences: FriendsMenuPreferences) {
  try {
    storage().setItem(FRIENDS_MENU_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Preferences still apply in memory when persistence is unavailable.
  }
}

export function friendsForMenu<Friend extends FriendsMenuPreferenceFriend>(
  friends: Friend[],
  preferences: FriendsMenuPreferences,
  locale: string,
  search = ""
) {
  const matches = menuSearchFilter(search);

  return friends
    .filter((friend) => preferences.showOffline || friend.online || friend.unreadCount > 0)
    .filter(matches)
    .slice()
    .sort((left, right) => {
      const unreadDifference = Number(right.unreadCount > 0) - Number(left.unreadCount > 0);
      if (unreadDifference !== 0) return unreadDifference;

      const onlineDifference = Number(right.online) - Number(left.online);
      if (onlineDifference !== 0) return onlineDifference;

      if (preferences.sort === "recent") {
        const activityDifference = activityTime(right.lastSeenAt) - activityTime(left.lastSeenAt);
        if (activityDifference !== 0) return activityDifference;
      }

      return left.name.localeCompare(right.name, locale, { sensitivity: "base" })
        || left.username.localeCompare(right.username, locale, { sensitivity: "base" });
    });
}

export function menuSearchFilter(search: string) {
  const query = normalizeFriendSearch(search);
  return (person: { name: string; username: string }) =>
    !query || normalizeFriendSearch(`${person.name} ${person.username}`).includes(query);
}

function normalizeFriendSearch(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase();
}

function activityTime(value: string | null) {
  if (!value) return 0;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}
