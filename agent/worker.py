"""Single-flight agent worker; scale replicas using Java's SKIP LOCKED claim."""
import json
import os
import signal
import threading
import time
import uuid
from runtime import Gateway, ModelClient, run_agent, PROMPT_VERSION, TransportHTTPError, LeaseLost, CheckpointUnavailable, BudgetExceeded


def main():
    secret = os.environ.get("AGENT_SECRET", "")
    if len(secret) < 32:
        raise ValueError("AGENT_SECRET must contain at least 32 characters")
    from models import profiles
    profiles()  # Validate deployment catalog without requiring a particular provider key.
    gateway = Gateway(os.environ.get("API_URL", "http://api:8080"), secret)
    stopped = threading.Event()
    gateway.lease_lost=threading.Event()
    worker_id=str(uuid.uuid4());current={};lock=threading.Lock()
    def heartbeat():
        while not stopped.is_set():
            with lock:active=dict(current)
            try:
                result=gateway.call('/heartbeat',{'workerId':worker_id,**active})
                with lock:
                    if active and active==current and not result.get('leaseValid',False):gateway.lease_lost.set()
            except Exception:
                # A transient API outage is retried; the database lease is still the fence.
                pass
            stopped.wait(10)
    threading.Thread(target=heartbeat,daemon=True).start()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stopped.set())
    while not stopped.is_set():
        run = None
        try:
            run = gateway.call("/claim", {})
            if run:
                gateway.lease_lost.clear()
                with lock:current.update(runId=run['id'],leaseToken=run['leaseToken'])
                model = None
                try:
                    request = run.get('request_json') or {}
                    binding = request.get('modelBinding')
                    model = ModelClient(binding['id'] if binding else request.get('modelProfile') or 'default', binding)
                    checkpoint = run_agent(run, gateway, model)
                except (LeaseLost,CheckpointUnavailable):
                    raise
                except Exception as exc:
                    # Recover transient provider failures from the last durable step after reaping.
                    if isinstance(exc,(TimeoutError,ConnectionError,OSError)) or isinstance(exc,TransportHTTPError) and (exc.status==429 or exc.status>=500):
                        raise
                    failure = "AGENT_DAILY_BUDGET_EXCEEDED" if isinstance(exc,BudgetExceeded) else "Agent provider/runtime failure: " + type(exc).__name__
                    if isinstance(exc, TransportHTTPError):
                        failure += f" (HTTP {exc.status})"
                    checkpoint = {"leaseToken": run["leaseToken"], "state": "FAILED", "proposal": None,
                        "answer": None, "error": failure,
                        "telemetry": {"promptVersion": PROMPT_VERSION, "model": model.model if model else "unavailable"}}
                gateway.call(f'/runs/{run["id"]}/checkpoint', checkpoint)
                print(json.dumps({"event": "agent_checkpoint", "runId": run["id"], "state": checkpoint["state"]}), flush=True)
        except Exception as exc:
            # Never log exception bodies or user messages, keys and lease tokens.
            print(json.dumps({"event": "agent_transport_error", "runId": run["id"] if run else None, "type": type(exc).__name__}), flush=True)
        finally:
            with lock:current.clear()
        stopped.wait(0.3 if run else 0.5)


if __name__ == "__main__":
    main()
