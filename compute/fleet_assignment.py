"""Bounded min-max vehicle routing; full feasibility remains the planner's job."""
import math
import re
from functools import lru_cache


def improve_routes(routes, estimate, score, limits, fixed_orders, max_rounds=8):
    """Best-improvement search: 2-opt, relocation and pair swaps, with a fixed work budget."""
    durations=[estimate(i,route) for i,route in enumerate(routes)]
    fixed_sets=[set(ids) for ids in fixed_orders]
    rounds=0
    for _ in range(max_rounds):
        best_score=score(durations)
        best=None

        def consider(changes):
            nonlocal best,best_score
            trial=durations[:]
            for i,route in changes:
                if len(route)>8 or tuple(p for p in route if p in fixed_sets[i])!=fixed_orders[i]: return
                trial[i]=estimate(i,route)
                if trial[i]>limits[i]+1e-7: return
            candidate=score(trial)
            if candidate<best_score:
                best_score=candidate
                best=changes,trial

        for i,a in enumerate(routes):
            for j in range(len(a)):
                for k in range(j+2,len(a)+1):
                    consider(((i,a[:j]+a[j:k][::-1]+a[k:]),))
                if a[j] in fixed_sets[i]: continue
                remaining=a[:j]+a[j+1:]
                for k in range(len(remaining)+1):
                    consider(((i,remaining[:k]+a[j:j+1]+remaining[k:]),))
                for other,b in enumerate(routes):
                    if i==other: continue
                    if len(b)<8:
                        for k in range(len(b)+1):
                            consider(((i,remaining),(other,b[:k]+a[j:j+1]+b[k:])))
                    if other>i:
                        for k,point in enumerate(b):
                            if point not in fixed_sets[other]:
                                consider(((i,a[:j]+b[k:k+1]+a[j+1:]),(other,b[:k]+a[j:j+1]+b[k+1:])))
        if best is None: break
        changes,durations=best
        for i,route in changes: routes[i]=route
        rounds+=1
    return durations,rounds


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
    # Internal integer keys also preserve API compatibility for duplicate fixed IDs on different aircraft.
    pool=[]
    routes=[]
    for task in resolved:
        first=len(pool)
        pool.extend(task["waypoints"])
        routes.append(tuple(range(first,len(pool))))
    fixed_orders=routes[:]
    first=len(pool)
    pool.extend(sorted(pending,key=lambda p:p["id"]))
    pending=list(range(first,len(pool)))
    limits=[task.get("latestArrivalSeconds",config["maxDurationSeconds"]) for task in resolved]

    @lru_cache(maxsize=4096)
    def travel(a,b):
        horizontal=math.hypot(b[0]-a[0],b[1]-a[1])/config["speedMps"]
        vertical=abs(b[2]-a[2])/(config["climbSpeedMps"] if b[2]>=a[2] else config["descentSpeedMps"])
        return math.ceil(max(horizontal,vertical)/dt-1e-10)*dt

    @lru_cache(maxsize=8192)
    def estimate(index,route):
        task=resolved[index]
        chain=[task["start"]]+[pool[p]["position"] for p in route]+[task["goal"]]
        return task.get("earliestDepartureSeconds",0)+sum(pool[p]["dwellSeconds"] for p in route)+sum(travel(a,b) for a,b in zip(chain,chain[1:]))

    def score(durations): return round(max(durations),8),round(sum(durations),8)

    while pending:
        durations=[estimate(i,route) for i,route in enumerate(routes)]
        best=None
        for point in pending:
            for index,route in enumerate(routes):
                if len(route)>=8: continue
                for slot in range(len(route)+1):
                    waypoints=route[:slot]+(point,)+route[slot:]
                    duration=estimate(index,waypoints)
                    if duration>limits[index]+1e-7: continue
                    trial=durations[:];trial[index]=duration
                    rank=(*score(trial),resolved[index]["uavId"],slot,pool[point]["id"])
                    if best is None or rank<best[0]: best=(rank,index,waypoints,point)
        if best is None: raise ValueError("Assignment has no insertion within estimated duration/capacity; no partial assignment returned")
        _,index,waypoints,point=best
        routes[index]=waypoints
        pending.remove(point)
    initial=max(estimate(i,route) for i,route in enumerate(routes))
    durations,rounds=improve_routes(routes,estimate,score,limits,fixed_orders)
    for task,route in zip(resolved,routes): task["waypoints"]=[pool[p] for p in route]
    return resolved,{"model":"balanced-vrp-local-search-v2",
        "initialMakespanSeconds":initial,"estimatedMakespanSeconds":max(durations),"localSearchRounds":rounds,
        "routes":[{"uavId":t["uavId"],"waypoints":t["waypoints"],"estimatedSeconds":seconds} for t,seconds in zip(resolved,durations)],
        "limitations":["Travel-time estimates ignore obstacles, interference and inter-UAV conflicts",
                       "Existing waypoint relative order preserved; new points may be inserted between them",
                       "Bounded local search is not globally optimal or complete; failed downstream planning does not retry alternative assignments"]}
