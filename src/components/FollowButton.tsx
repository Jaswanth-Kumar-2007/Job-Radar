"use client";
import Link from "next/link";
import Icon from "./Icons";
import { useUser } from "./UserProvider";

/** Follow / unfollow a company (watchlist). Logged-out visitors are sent to log in. */
export default function FollowButton({ companyKey, name }: { companyKey: string; name: string }) {
  const { user, ready, follows, toggleFollow } = useUser();
  if (!ready) return null;
  if (!user) return <Link className="btn follow" href={`/login?next=/companies/${companyKey}`}><Icon name="plus" size={15} /> Follow {name}</Link>;
  const on = follows.has(companyKey);
  return <button type="button" className={`btn follow ${on ? "on" : ""}`} aria-pressed={on} onClick={() => toggleFollow(companyKey)}>
    <Icon name={on ? "check" : "plus"} size={15} /> {on ? "Following" : "Follow"}</button>;
}
