"""Dayflow planner collections.

Every document carries:
- ``id``: client-generated UUID (unique per user)
- ``user_id``: owner (``users.id``)
- ``updated_at``: client edit time, used for last-write-wins merges
- ``server_updated_at``: server write time, used for ``GET /dayflow/sync?since=``
- ``deleted_at``: tombstone; deleted rows stay so other devices learn about the deletion
"""

from __future__ import annotations

RESOURCE_COLLECTIONS: dict[str, str] = {
    "categories": "dayflow_categories",
    "series": "dayflow_series",
    "tasks": "dayflow_tasks",
    "goals": "dayflow_goals",
    "reviews": "dayflow_reviews",
}

SETTINGS_COLLECTION = "dayflow_settings"
PROFILES_COLLECTION = "dayflow_profiles"

ALL_COLLECTIONS = (*RESOURCE_COLLECTIONS.values(), SETTINGS_COLLECTION, PROFILES_COLLECTION)

MAX_SYNC_BATCH = 2000
MAX_LIST_LIMIT = 5000
