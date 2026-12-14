import { FriendsMenuClient } from "@/components/FriendsMenuClient";
import { friendsMenuDataForUser, type FriendsMenuUser } from "@/lib/friends-menu";

export async function FriendsMenu({ user }: { user: FriendsMenuUser }) {
  return <FriendsMenuClient initialData={await friendsMenuDataForUser(user)} />;
}
