FROM python:3.12-slim@sha256:6b25cbe6577518889d553cdd5a5da97d259348d8f6e45b527dd731caaba27a07
WORKDIR /app
COPY compute/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt && useradd --uid 10003 --no-create-home agent
COPY compute/*.py compute/radio_limits.json /engine/
COPY agent/ /app/
COPY airtwin-api/src/main/resources/agent-models.json /app/models.json
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/engine
USER agent
CMD ["python", "worker.py"]
