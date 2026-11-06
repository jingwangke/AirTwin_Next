"""Bounded deterministic insertion; full feasibility remains the planner's job."""
import math
import re


def assign_waypoints(tasks,points,bounds,config):
    if not isinstance(points,list) or not 1<=len(points)<=32:
        raise ValueError("unassignedWaypoints must contain 1 to 32 points")
    existing={p["id"] for task in tasks for p in task["waypoints"]}
    pending=[]
    for point in points:
        if not isinstance(point,dict) or not {"id","position"}<=set(point) or set(point)-{"id","position","dwellSeconds"}:
            raise ValueError("Unassigned waypoint requires id, position and optional dwellSeconds")
        pid=point["id"]
        if not isinstance(pid,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}",pid) or pid in existing:
            raise ValueError("Unassigned waypoint IDs must be unique and not already assigned")
        existing.add(pid)
        position=point["position"]
        if not isinstance(position,list) or len(position)!=3: raise ValueError("Unassigned waypoint position must be [x,y,z]")
        for value,limit in zip(position,(bounds["widthM"],bounds["lengthM"],bounds["maxAltitudeM"])):
            if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or not 0<=value<=limit:
                raise ValueError("Unassigned waypoint outside finite scene bounds")
        dwell=point.get("dwellSeconds",0)
        if isinstance(dwell,bool) or not isinstance(dwell,(int,float)) or not math.isfinite(dwell) or not 0<=dwell<=120:
            raise ValueError("Unassigned dwellSeconds must be finite in [0, 120]")
        if abs(dwell/config["timeStepSeconds"]-round(dwell/config["timeStepSeconds"]))>1e-7:
            raise ValueError("Unassigned dwellSeconds must be a multiple of timeStepSeconds")
        pending.append({"id":pid,"position":tuple(float(x) for x in position),"dwellSeconds":float(dwell)})
    resolved=[{**task,"waypoints":list(task["waypoints"])} for task in tasks]
    if len(points)>sum(8-len(t["waypoints"]) for t in resolved): raise ValueError("Insufficient waypoint capacity (8 per UAV)")
    dt=config["timeStepSeconds"]
    def estimate(task):
        chain=[task["start"]]+[p["position"] for p in task["waypoints"]]+[task["goal"]]
        total=sum(p["dwellSeconds"] for p in task["waypoints"])
        for a,b in zip(chain,chain[1:]):
            horizontal=math.hypot(b[0]-a[0],b[1]-a[1])/config["speedMps"]
            vertical=abs(b[2]-a[2])/(config["climbSpeedMps"] if b[2]>=a[2] else config["descentSpeedMps"])
            total+=math.ceil(max(horizontal,vertical)/dt-1e-10)*dt
        return total+task.get("earliestDepartureSeconds",0)
    while pending:
        durations=[estimate(task) for task in resolved]
        best=None
        for point in sorted(pending,key=lambda p:p["id"]):
            for index,task in enumerate(resolved):
                if len(task["waypoints"])>=8: continue
                for slot in range(len(task["waypoints"])+1):
                    waypoints=task["waypoints"][:slot]+[point]+task["waypoints"][slot:]
                    duration=estimate({**task,"waypoints":waypoints})
                    if duration>task.get("latestArrivalSeconds",config["maxDurationSeconds"]): continue
                    trial=durations[:];trial[index]=duration
                    score=(max(trial),sum(trial),task["uavId"],slot,point["id"])
                    if best is None or score<best[0]: best=(score,index,waypoints,point)
        if best is None: raise ValueError("Assignment has no insertion within estimated duration/capacity; no partial assignment returned")
        _,index,waypoints,point=best
        resolved[index]["waypoints"]=waypoints
        pending.remove(point)
    return resolved,{"model":"deterministic-balanced-insertion-v1",
        "estimatedMakespanSeconds":max(estimate(t) for t in resolved),
        "routes":[{"uavId":t["uavId"],"waypoints":t["waypoints"],"estimatedSeconds":estimate(t)} for t in resolved],
        "limitations":["Travel-time estimates ignore obstacles, interference and inter-UAV conflicts",
                       "Existing waypoint relative order preserved; new points may be inserted between them",
                       "Greedy assignment is not globally optimal or complete; failed downstream planning does not retry alternative assignments"]}
