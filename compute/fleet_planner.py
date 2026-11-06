"""Bounded 3D-time CBS-style planner, with immutable radio input and no globals.

The original continuous conflict predicate/trajectory-constraint branching is
retained. This is not a port of the original dynamic load/replanning controller.
"""
import heapq
import itertools
import math
import re
from functools import lru_cache
from shapely.geometry import LineString, Point, box, shape
from shapely.strtree import STRtree
from fleet_geometry import conflict_interval, first_conflict, segments
from fleet_radio import RadioGrid, ScheduledRadio

OPTIONS={"radioJobId","tasks","gridResolutionM","altitudeLayersM","timeStepSeconds",
         "speedMps","climbSpeedMps","descentSpeedMps","safetyMarginM",
         "horizontalSeparationM","verticalSeparationM","minSinrDb","communicationWeight",
         "maxDurationSeconds","maxCbsNodes","maxLowLevelExpansions","noFlyZones","sectorActivityFactors","sectorActivitySchedule","unassignedWaypoints"}


def number(value,name,low,high):
    if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or not low<=value<=high:
        raise ValueError(f"{name} must be a finite number in [{low}, {high}]")
    return float(value)


def configuration(document,options):
    if set(options)-OPTIONS: raise ValueError("Unsupported fleet options: "+", ".join(sorted(set(options)-OPTIONS)))
    if not isinstance(options.get("radioJobId"),str): raise ValueError("radioJobId is required")
    if "sectorActivityFactors" in options and not isinstance(options["sectorActivityFactors"],list):
        raise ValueError("sectorActivityFactors must be an explicit list")
    if "sectorActivitySchedule" in options and "sectorActivityFactors" in options:
        raise ValueError("Specify a schedule or fixed activity factors, not both")
    rules={"gridResolutionM":(10,2,100),"timeStepSeconds":(1,.5,10),"speedMps":(10,.1,100),
           "climbSpeedMps":(3,.1,10),"descentSpeedMps":(3,.1,10),"safetyMarginM":(2,0,100),
           "horizontalSeparationM":(5,.1,100),"verticalSeparationM":(3,.1,100),
           "minSinrDb":(-8,-50,100),"communicationWeight":(0,0,100),
           "maxDurationSeconds":(120,1,600),"maxCbsNodes":(80,1,200),"maxLowLevelExpansions":(30000,1,100000)}
    config={key:number(options.get(key,default),key,low,high) for key,(default,low,high) in rules.items()}
    for key in ("maxCbsNodes","maxLowLevelExpansions"):
        if not config[key].is_integer(): raise ValueError(f"{key} must be an integer")
        config[key]=int(config[key])
    slots=config["maxDurationSeconds"]/config["timeStepSeconds"]
    if abs(slots-round(slots))>1e-7 or slots<1: raise ValueError("maxDurationSeconds must be a positive multiple of timeStepSeconds")
    config["maxSlots"]=int(round(slots))
    layers=options.get("altitudeLayersM")
    if not isinstance(layers,list) or not 1<=len(layers)<=8: raise ValueError("altitudeLayersM must contain 1 to 8 explicit heights")
    layers=[number(z,"altitude",.1,document["bounds"]["maxAltitudeM"]) for z in layers]
    if len(set(layers))!=len(layers): raise ValueError("Duplicate altitude layer")
    config["altitudeLayersM"]=sorted(layers)
    bounds=document["bounds"]
    cells=(math.floor(bounds["widthM"]/config["gridResolutionM"])+1)*(math.floor(bounds["lengthM"]/config["gridResolutionM"])+1)*len(layers)
    if cells>100000: raise ValueError("Fleet spatial grid exceeds 100000 nodes")
    tasks=options.get("tasks")
    if not isinstance(tasks,list) or not 1<=len(tasks)<=8: raise ValueError("tasks must contain 1 to 8 UAV tasks")
    normalized=[]; ids=set()
    for task in tasks:
        if not isinstance(task,dict) or not {"uavId","start","goal"}<=set(task) or set(task)-{"uavId","start","goal","waypoints","earliestDepartureSeconds","latestArrivalSeconds"}:
            raise ValueError("Each task requires uavId, start, goal and optional ordered waypoints")
        uid=task["uavId"]
        if not isinstance(uid,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}",uid) or uid in ids: raise ValueError("Invalid or duplicate UAV id")
        ids.add(uid)
        item={"uavId":uid}
        for key,default in (("earliestDepartureSeconds",0),("latestArrivalSeconds",config["maxDurationSeconds"])):
            value=number(task.get(key,default),key,0,config["maxDurationSeconds"])
            if abs(value/config["timeStepSeconds"]-round(value/config["timeStepSeconds"]))>1e-7:
                raise ValueError(f"{key} must be a multiple of timeStepSeconds")
            item[key]=value
        if item["earliestDepartureSeconds"]>item["latestArrivalSeconds"]:
            raise ValueError("earliestDepartureSeconds must not exceed latestArrivalSeconds")
        for key in ("start","goal"):
            point=task[key]
            if not isinstance(point,list) or len(point)!=3: raise ValueError(f"{key} must be [x,y,z]")
            item[key]=tuple(number(v,key,0,limit) for v,limit in zip(point,(bounds["widthM"],bounds["lengthM"],bounds["maxAltitudeM"])))
        waypoints=task.get("waypoints",[])
        if not isinstance(waypoints,list) or len(waypoints)>8: raise ValueError("At most 8 ordered waypoints per UAV")
        item["waypoints"]=[]; waypoint_ids=set()
        for index,waypoint in enumerate(waypoints):
            if not isinstance(waypoint,dict) or "position" not in waypoint or set(waypoint)-{"id","position","dwellSeconds"}:
                raise ValueError("Waypoint requires position, optional id and dwellSeconds")
            wid=waypoint.get("id",f"P{index+1}")
            if not isinstance(wid,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}",wid) or wid in waypoint_ids: raise ValueError("Invalid or duplicate waypoint id")
            waypoint_ids.add(wid)
            point=waypoint["position"]
            if not isinstance(point,list) or len(point)!=3: raise ValueError("Waypoint position must be [x,y,z]")
            position=tuple(number(v,"waypoint",0,limit) for v,limit in zip(point,(bounds["widthM"],bounds["lengthM"],bounds["maxAltitudeM"])))
            dwell=number(waypoint.get("dwellSeconds",0),"dwellSeconds",0,120)
            if abs(dwell/config["timeStepSeconds"]-round(dwell/config["timeStepSeconds"]))>1e-7:
                raise ValueError("Waypoint dwellSeconds must be a multiple of timeStepSeconds")
            item["waypoints"].append({"id":wid,"position":position,"dwellSeconds":dwell})
        normalized.append(item)
    return config,normalized


class Environment:
    def __init__(self,document,buildings,options,config,radio):
        self.config,self.radio=config,radio
        bounds=document["bounds"]; margin=config["safetyMarginM"]
        if 2*margin>=min(bounds["widthM"],bounds["lengthM"],bounds["maxAltitudeM"]): raise ValueError("Safety margin leaves no flight volume")
        self.boundary=box(margin,margin,bounds["widthM"]-margin,bounds["lengthM"]-margin)
        self.min_z,self.max_z=margin,bounds["maxAltitudeM"]-margin
        # Circumscribed polygon buffer keeps clearance conservative between arc vertices.
        radius=margin/math.cos(math.pi/64)
        self.obstacles=[(shape(b["geometry"]).buffer(radius,quad_segs=16),-margin,b["heightM"]+margin) for b in buildings]
        zones=options.get("noFlyZones",[])
        if not isinstance(zones,list) or len(zones)>100: raise ValueError("noFlyZones must be a list of at most 100 cylinders")
        for zone in zones:
            if not isinstance(zone,dict) or set(zone)-{"xM","yM","radiusM","minAltitudeM","maxAltitudeM"}: raise ValueError("Invalid no-fly zone fields")
            x=number(zone.get("xM"),"no-fly x",0,bounds["widthM"])
            y=number(zone.get("yM"),"no-fly y",0,bounds["lengthM"])
            r=number(zone.get("radiusM"),"no-fly radius",.1,100000)
            low=number(zone.get("minAltitudeM",0),"no-fly floor",0,bounds["maxAltitudeM"])
            high=number(zone.get("maxAltitudeM",bounds["maxAltitudeM"]),"no-fly ceiling",0,bounds["maxAltitudeM"])
            if high<low: raise ValueError("No-fly ceiling must not be below floor")
            self.obstacles.append((Point(x,y).buffer((r+margin)/math.cos(math.pi/64),quad_segs=16),low-margin,high+margin))
        self.obstacle_index=STRtree([footprint for footprint,low,high in self.obstacles])
        self.step=config["gridResolutionM"]; self.layers=config["altitudeLayersM"]
        if self.layers[0]<radio.heights[0] or self.layers[-1]>radio.heights[-1]: raise ValueError("Planning altitude layers lie outside the source Radio Map")
        self.nx=math.floor(bounds["widthM"]/self.step); self.ny=math.floor(bounds["lengthM"]/self.step)
        self.edge=lru_cache(maxsize=50000)(self._edge)
        self.geometry=lru_cache(maxsize=50000)(self._geometry)
        self.timed_edge=lru_cache(maxsize=50000)(self._timed_edge)

    def _geometry(self,a,b):
        if any(not self.min_z<=p[2]<=self.max_z for p in (a,b)): return False
        line=Point(a[:2]) if a[:2]==b[:2] else LineString([a[:2],b[:2]])
        if not self.boundary.covers(line): return False
        for index in self.obstacle_index.query(line):
            footprint,low,high=self.obstacles[int(index)]
            if a[2]==b[2]:
                if not low<=a[2]<=high: continue
                first,last=0.,1.
            else:
                t0,t1=(low-a[2])/(b[2]-a[2]),(high-a[2])/(b[2]-a[2])
                first,last=max(0.,min(t0,t1)),min(1.,max(t0,t1))
                if first>last: continue
            p=tuple(x+(y-x)*first for x,y in zip(a,b));q=tuple(x+(y-x)*last for x,y in zip(a,b))
            portion=Point(p[:2]) if p[:2]==q[:2] else LineString([p[:2],q[:2]])
            if footprint.intersects(portion): return False
        return True

    def _edge(self,a,b):
        if not self.geometry(a,b): return None
        value=self.radio.edge_minimum(a,b)
        return value if value is not None and value>=self.config["minSinrDb"] else None

    def _timed_edge(self,a,b,t0,t1):
        if not isinstance(self.radio,ScheduledRadio): return self.edge(a,b)
        if not self.geometry(a,b): return None
        value=self.radio.timed_minimum(a,b,t0,t1)
        return value if value is not None and value>=self.config["minSinrDb"] else None

    def neighbors(self,point,goal):
        result={point}
        ix,iy=round(point[0]/self.step),round(point[1]/self.step)
        on_grid=(abs(point[0]-ix*self.step)<1e-7 and abs(point[1]-iy*self.step)<1e-7 and point[2] in self.layers)
        if on_grid:
            for dx,dy in itertools.product((-1,0,1),repeat=2):
                if 0<=ix+dx<=self.nx and 0<=iy+dy<=self.ny: result.add(((ix+dx)*self.step,(iy+dy)*self.step,point[2]))
            layer=self.layers.index(point[2])
            for index in (layer-1,layer+1):
                if 0<=index<len(self.layers): result.add((point[0],point[1],self.layers[index]))
        else:
            # Exact start/goal coordinates are never silently snapped to the lattice.
            for dx,dy in itertools.product((-1,0,1),repeat=2):
                if 0<=ix+dx<=self.nx and 0<=iy+dy<=self.ny:
                    for z in sorted(self.layers,key=lambda z:abs(z-point[2]))[:2]:
                        result.add(((ix+dx)*self.step,(iy+dy)*self.step,z))
        if math.hypot(point[0]-goal[0],point[1]-goal[1])<=2*self.step: result.add(goal)
        return sorted(result)


def duration(a,b,c):
    horizontal=math.hypot(b[0]-a[0],b[1]-a[1])/c["speedMps"]
    vertical=abs(b[2]-a[2])/(c["climbSpeedMps"] if b[2]>=a[2] else c["descentSpeedMps"])
    return max(horizontal,vertical)


def low_level(task,env,c,constraints,budget):
    start,goal=task["start"],task["goal"]
    dt=c["timeStepSeconds"]; horizon=c["maxDurationSeconds"]
    checkpoints=[*task["waypoints"],{"position":goal,"dwellSeconds":0}]
    earliest_goal=(env.radio.earliest_hold_slot(goal,c["minSinrDb"],dt) if isinstance(env.radio,ScheduledRadio) else 0)
    if earliest_goal is None: return None
    def heuristic(point,phase,slot):
        targets=[point]+[x["position"] for x in checkpoints[phase:]]
        travel=sum(duration(a,b,c) for a,b in zip(targets,targets[1:]))+sum(x["dwellSeconds"] for x in checkpoints[phase:])
        return max(travel,(earliest_goal-slot)*dt)
    serial=itertools.count(); state=(start,0,0)
    queue=[(heuristic(start,0,0),next(serial),0.,state)]
    cost={state:0.}; parent={}; expanded=0
    def forbidden(a,b,t0,t1):
        return any(conflict_interval((a,b,t0,t1),other,c["horizontalSeparationM"],c["verticalSeparationM"]) is not None for other in constraints)
    while queue:
        _,_,old,current=heapq.heappop(queue)
        if old!=cost.get(current): continue
        expanded+=1;budget[0]+=1
        if expanded>c["maxLowLevelExpansions"] or budget[0]>300000:
            raise ValueError("Fleet low-level search budget exhausted; no incomplete plan is returned")
        point,slot,phase=current
        if slot*dt+heuristic(point,phase,slot)>task["latestArrivalSeconds"]+1e-7: continue
        target=checkpoints[phase]["position"]
        if slot*dt>=task["earliestDepartureSeconds"] and point==goal and phase==len(checkpoints)-1 and not forbidden(point,point,slot*dt,horizon) and env.timed_edge(point,point,slot*dt,horizon) is not None:
            chain=[current]
            while chain[-1]!=state: chain.append(parent[chain[-1]])
            chain.reverse()
            points=[];times=[];visits=[]
            for p,t,stage in chain:
                if not points or p!=points[-1] or t*dt!=times[-1]: points.append(p);times.append(t*dt)
            for previous,next_state in zip(chain,chain[1:]):
                if next_state[2]>previous[2]:
                    waypoint=checkpoints[previous[2]]
                    visits.append({"id":waypoint["id"],"position":waypoint["position"],
                                   "arrivalSeconds":previous[1]*dt,"departureSeconds":next_state[1]*dt,"dwellSeconds":waypoint["dwellSeconds"]})
            return {"uavId":task["uavId"],"points":points,"timesSeconds":times,"waypointVisits":visits,"cost":old,"expandedNodes":expanded}
        if slot*dt>=task["earliestDepartureSeconds"] and point==target and phase<len(checkpoints)-1:
            end=slot+round(checkpoints[phase]["dwellSeconds"]/dt)
            if end<=c["maxSlots"] and not forbidden(point,point,slot*dt,end*dt):
                sinr=env.timed_edge(point,point,slot*dt,end*dt)
                if sinr is not None:
                    penalty=max(0.,(5-sinr)/max(1.,5-c["minSinrDb"]))**2
                    candidate=old+(end-slot)*dt*(1+c["communicationWeight"]*penalty)
                    next_state=(point,end,phase+1)
                    if candidate<cost.get(next_state,math.inf):
                        cost[next_state]=candidate;parent[next_state]=current
                        heapq.heappush(queue,(candidate+heuristic(point,phase+1,end),next(serial),candidate,next_state))
        for other in env.neighbors(point,target):
            if slot*dt<task["earliestDepartureSeconds"] and other!=point: continue
            slots=max(1,math.ceil(duration(point,other,c)/dt-1e-10))
            end=slot+slots
            if end*dt>task["latestArrivalSeconds"]+1e-7 or forbidden(point,other,slot*dt,end*dt): continue
            sinr=env.timed_edge(point,other,slot*dt,end*dt)
            if sinr is None: continue
            penalty=max(0.,(5-sinr)/max(1.,5-c["minSinrDb"]))**2
            candidate=old+slots*dt*(1+c["communicationWeight"]*penalty)
            next_state=(other,end,phase)
            if candidate>=cost.get(next_state,math.inf): continue
            cost[next_state]=candidate;parent[next_state]=current
            heapq.heappush(queue,(candidate+heuristic(other,phase,end),next(serial),candidate,next_state))
    return None


def plan_fleet(job,buildings,dependency,progress=lambda value:None):
    document,options=job["snapshot"]["document"],job["options"]
    c,tasks=configuration(document,options)
    assignment=None
    if "unassignedWaypoints" in options:
        from fleet_assignment import assign_waypoints
        tasks,assignment=assign_waypoints(tasks,options["unassignedWaypoints"],document["bounds"],c)
    scheduled="sectorActivitySchedule" in options
    radio=(ScheduledRadio(dependency,job["snapshot"],options["radioJobId"],options["sectorActivitySchedule"],c["maxDurationSeconds"],c["timeStepSeconds"])
           if scheduled else RadioGrid(dependency,job["snapshot"],options["radioJobId"],options.get("sectorActivityFactors")))
    env=Environment(document,buildings,options,c,radio)
    horizon=c["maxDurationSeconds"]; h=c["horizontalSeparationM"];v=c["verticalSeparationM"]
    for task in tasks:
        for endpoint in ("start","goal"):
            point=task[endpoint]
            if not env.geometry(point,point) or (endpoint=="start" and env.timed_edge(point,point,0,0) is None) or (not scheduled and env.edge(point,point) is None):
                raise ValueError(f'{task["uavId"]} {endpoint} violates obstacle/boundary/radio constraints')
        for waypoint in task["waypoints"]:
            point=waypoint["position"]
            if not env.geometry(point,point) or (not scheduled and env.edge(point,point) is None):
                raise ValueError(f'{task["uavId"]} waypoint violates obstacle/boundary/radio constraints')
    for a,b in itertools.combinations(tasks,2):
        for key in ("start","goal"):
            if conflict_interval((a[key],a[key],0,horizon),(b[key],b[key],0,horizon),h,v):
                raise ValueError(f"UAV {key} positions violate required separation; shared depots need explicit scheduling")
    by_id={t["uavId"]:t for t in tasks};budget=[0]
    root={}; constraints={uid:frozenset() for uid in by_id}
    for i,task in enumerate(tasks):
        progress(20+int(20*i/len(tasks)))
        path=low_level(task,env,c,frozenset(),budget)
        if path is None: raise ValueError(f'{task["uavId"]} has no feasible path within the duration/grid bounds')
        root[task["uavId"]]=path
    serial=itertools.count()
    queue=[(sum(p["cost"] for p in root.values()),next(serial),constraints,root)]
    visited=set(); expanded=0
    while queue and expanded<c["maxCbsNodes"]:
        _,_,constraints,paths=heapq.heappop(queue);expanded+=1
        progress(40+int(50*expanded/c["maxCbsNodes"]))
        conflict=first_conflict(paths,horizon,h,v)
        if conflict is None:
            # Independent final validation includes post-arrival holding until horizon.
            for path in paths.values():
                task=by_id[path["uavId"]]
                if path["timesSeconds"][-1]>task["latestArrivalSeconds"]+1e-7:
                    raise RuntimeError("Final fleet arrival window audit failed")
                if path["timesSeconds"][-1]<task["earliestDepartureSeconds"] or any(
                        visit["arrivalSeconds"]<task["earliestDepartureSeconds"] for visit in path["waypointVisits"]):
                    raise RuntimeError("Final fleet mission release audit failed")
                for a,b,t0,t1 in segments(path,horizon):
                    if t0<task["earliestDepartureSeconds"] and (a!=task["start"] or b!=task["start"]):
                        raise RuntimeError("Final fleet departure window audit failed")
                minimum=math.inf
                for a,b,t0,t1 in segments(path,horizon):
                    value=env.timed_edge(a,b,t0,t1)
                    if value is None or duration(a,b,c)>t1-t0+1e-7: raise RuntimeError("Final fleet geometry/radio/speed audit failed")
                    minimum=min(minimum,value)
                path["minSinrDb"]=minimum
                path["arrivalSeconds"]=path["timesSeconds"][-1]
                path["timeWindow"]={key:task[key] for key in ("earliestDepartureSeconds","latestArrivalSeconds")}
            return {"engine":"bounded-3d-time-cbs-scheduled-radio-v1" if scheduled else "bounded-3d-time-cbs-static-radio-v1","paths":[paths[uid] for uid in sorted(paths)],
                    "radioJobId":options["radioJobId"],"radioSceneSha256":job["snapshot"]["content_sha256"],
                    "settings":c,"cbsExpandedNodes":expanded,"totalLowLevelExpandedNodes":budget[0],
                    "assignment":assignment,
                    "radioScenario":{"model":"scheduled-sector-activity-v1" if scheduled else ("fixed-sector-activity-v1" if options.get("sectorActivityFactors") is not None else "source-sinr"),
                                     "sectorActivityFactors":options.get("sectorActivityFactors"),"sectorActivitySchedule":options.get("sectorActivitySchedule")},
                    "continuousSeparationAuditPassed":True,"geometryAndRadioAuditPassed":True,
                    "limitations":["Prescribed cellwise radio scenario; no endogenous traffic/load evolution or throughput model",
                                   "All UAVs present at t=0 and hold at their goal until the fixed horizon",
                                   "Conservative trajectory-constraint branching; no completeness or global optimality guarantee",
                                   "No globally optimal assignment, shared-depot scheduling or online replanning",
                                   "No terrain, takeoff/landing or operational flight authorization"]}
        _,uid,vid,segment_u,segment_v=conflict
        for target,other in ((uid,segment_v),(vid,segment_u)):
            updated=dict(constraints);updated[target]=constraints[target]|{other}
            signature=tuple((key,tuple(sorted(value))) for key,value in sorted(updated.items()))
            if signature in visited: continue
            visited.add(signature)
            path=low_level(by_id[target],env,c,updated[target],budget)
            if path is None: continue
            replacement={**paths,target:path}
            heapq.heappush(queue,(sum(p["cost"] for p in replacement.values()),next(serial),updated,replacement))
    raise ValueError("CBS search exhausted its branches/node budget without a conflict-free plan")
