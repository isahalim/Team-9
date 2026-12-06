"""Simulated users for the demo. Only demo.py and the tests import this package.

personas.py  adapters that read Persona-data-to-ingest/ and the mock receipts into a UserStreams
user.py      the simulated user's own inputs: onboarding answer and her taps on nudges
"""

from .personas import PERSONA_DIR, PersonaSource, persona_streams, profile_from_persona, receipts_from_fixture
from .user import onboarding_period_start, simulate_answer

__all__ = ["PERSONA_DIR", "PersonaSource", "persona_streams", "profile_from_persona", "receipts_from_fixture",
           "onboarding_period_start", "simulate_answer"]
