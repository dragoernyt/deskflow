"""
Engangsværktøj: gør en eller flere e-mailadresser til administrator af Studio online.

Bruges KUN denne ene gang, til at oprette de(n) allerførste administrator(er), inden
adminsiden selv kan bruges til det. Bagefter klares det fra adminsiden.

Kør det sådan her på serveren (fra /var/www/studio):
    python3 bootstrap_admin.py din@mail.dk kollega@mail.dk

For hver e-mailadresse:
- Findes der allerede en bruger med den adresse, bliver den gjort til administrator.
- Findes der ikke, bliver personen inviteret (de får en mail med et link til at vælge
  deres egen adgangskode), og gjort til administrator med det samme.

Kræver, at SUPABASE_SERVICE_ROLE_KEY står i .env i samme mappe (læses automatisk).
"""

import os
import sys

import requests
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = "https://drfzsfyjqwfvsacfpqoc.supabase.co"
SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")


def headers():
    return {
        "apikey": SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }


def find_user_by_email(email: str):
    resp = requests.get(f"{SUPABASE_URL}/auth/v1/admin/users", headers=headers(), timeout=15)
    resp.raise_for_status()
    body = resp.json()
    users = body.get("users", body) if isinstance(body, dict) else body
    for u in users:
        if (u.get("email") or "").lower() == email.lower():
            return u
    return None


def invite_user(email: str):
    resp = requests.post(
        f"{SUPABASE_URL}/auth/v1/invite",
        headers=headers(),
        json={"email": email},
        timeout=15,
    )
    resp.raise_for_status()
    return resp.json()


def set_admin(user_id: str, current_app_metadata: dict):
    app_metadata = dict(current_app_metadata or {})
    app_metadata["is_admin"] = True
    resp = requests.put(
        f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}",
        headers=headers(),
        json={"app_metadata": app_metadata},
        timeout=15,
    )
    resp.raise_for_status()


def main():
    if not SERVICE_ROLE_KEY:
        print("Fejl: SUPABASE_SERVICE_ROLE_KEY er ikke sat i .env.")
        sys.exit(1)

    emails = sys.argv[1:]
    if not emails:
        print("Brug: python3 bootstrap_admin.py email1@mail.dk [email2@mail.dk ...]")
        sys.exit(1)

    for email in emails:
        existing = find_user_by_email(email)
        if existing:
            set_admin(existing["id"], existing.get("app_metadata"))
            print(f"{email}: findes allerede — gjort til administrator.")
        else:
            invited = invite_user(email)
            set_admin(invited["id"], invited.get("app_metadata"))
            print(f"{email}: inviteret (de får en mail) og gjort til administrator.")


if __name__ == "__main__":
    main()
