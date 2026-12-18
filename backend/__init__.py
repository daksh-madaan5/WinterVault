"""WinterVault backend API orchestration package (WP07).

Minimal package entrypoint. Importing `backend` does not initialize AWS
clients or require `boto3`.
"""

from __future__ import annotations

__all__ = ["config", "s3_cache"]
