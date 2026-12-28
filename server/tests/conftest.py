import os
import tempfile

os.environ["RINKSIGHT_DATA"] = tempfile.mkdtemp(prefix="rinksight-test-")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from rinksight.app import app  # noqa: E402
from rinksight.models import Base, engine  # noqa: E402


@pytest.fixture
def client():
    Base.metadata.drop_all(engine)
    with TestClient(app) as test_client:
        yield test_client
