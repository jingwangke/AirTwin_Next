"""Read-only real-building geometry benchmark; not an RF/flight acceptance test."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import random
import time
from shapely.geometry import shape
from engine import read_buildings
from fleet_planner import Environment, configuration, plan_fleet


def benchmark(path, height_field, samples=200, include_plan=False, grid=100, max_expansions=10000):
    data=Path(path).read_bytes()
    payload=json.loads(data.decode("utf-8-sig"))
    bounds=[shape(f["geometry"]).bounds for f in payload["features"]]
    lon=min(b[0] for b in bounds)-.0001
    lat=min(b[1] for b in bounds)-.0001
    width=math.ceil((max(b[2] for b in bounds)-lon)*111320*math.cos(math.radians(lat))+20)
    length=math.ceil((max(b[3] for b in bounds)-lat)*111320+20)
    document={"bounds":{"originLongitude":lon,"originLatitude":lat,"widthM":width,"lengthM":length,"maxAltitudeM":500}}
    started=time.perf_counter()
    buildings,warnings=read_buildings(data,document,{"heightField":height_field})
    parsing=time.perf_counter()-started
    options={"radioJobId":"benchmark-only","tasks":[{"uavId":"a","start":[10,10,80],"goal":[20,20,80]}],
             "altitudeLayersM":[20,80,120],"gridResolutionM":grid,"safetyMarginM":2}
    config,_=configuration(document,options)
    class ConstantRadio:
        heights=[20,80,120]
        def edge_minimum(self,a,b): return 10.
    # Identical query evaluator; only candidate selection is replaced.
    indexed=Environment(document,buildings,options,config,ConstantRadio())
    exhaustive=Environment(document,buildings,options,config,ConstantRadio())
    class AllCandidates:
        def query(self,line): return range(len(buildings))
    exhaustive.obstacle_index=AllCandidates()
    rng=random.Random(20261028)
    queries=[]
    for _ in range(samples):
        a=(rng.uniform(5,width-5),rng.uniform(5,length-5),rng.choice((20,80,120)))
        b=(min(width-5,max(5,a[0]+rng.uniform(-100,100))),
           min(length-5,max(5,a[1]+rng.uniform(-100,100))),rng.choice((20,80,120)))
        queries.append((a,b))
    def evaluate(env):
        start=time.perf_counter()
        values=[env.edge(a,b) for a,b in queries]
        return values,time.perf_counter()-start
    actual,indexed_seconds=evaluate(indexed)
    expected,exhaustive_seconds=evaluate(exhaustive)
    if actual!=expected: raise AssertionError("Spatial index differs from exhaustive collision checks")
    report={"sourceSha256":hashlib.sha256(data).hexdigest(),"buildingCount":len(buildings),
            "sceneWidthM":width,"sceneLengthM":length,"samples":samples,"seed":20261028,
            "gridResolutionM":grid,"maxLowLevelExpansions":max_expansions,
            "parseSeconds":parsing,"indexedSeconds":indexed_seconds,"exhaustiveSeconds":exhaustive_seconds,
            "matchingQueries":samples,"blockedQueries":sum(x is None for x in actual),
            "warnings":warnings,"scope":"Real building geometry with synthetic constant radio; not RF acceptance"}
    if include_plan:
        # Reproducible distinct endpoints near scene corners, selected only if
        # legal at 80m. No source geometry is removed or simplified.
        candidates=[(x,y,80.) for x,y in ((100,100),(width-100,length-100),
                    (100,length-100),(width-100,100),(width/2,100),(width/2,length-100))]
        endpoints=[]
        for desired in candidates:
            legal=None
            for radius in (0,25,50,75):
                for dx,dy in ((radius,0),(-radius,0),(0,radius),(0,-radius)):
                    point=(desired[0]+dx,desired[1]+dy,desired[2])
                    if indexed.edge(point,point) is not None and all(math.dist(point,p)>10 for p in endpoints):
                        legal=point;break
                if legal: break
            if legal is None: raise ValueError("No legal benchmark endpoint near the fixed candidate")
            endpoints.append(legal)
        tasks=[{"uavId":f"UAV{i+1}","start":list(endpoints[2*i]),"goal":list(endpoints[2*i+1])} for i in range(3)]
        source_hash=report["sourceSha256"]
        snapshot={"id":"benchmark","version":1,"content_sha256":source_hash,"document":document}
        layers=[]
        for height in (20,80,120):
            centers=[[x,y,height] for y in range(grid//2,length+grid//2,grid) for x in range(grid//2,width+grid//2,grid)]
            layers.append({"heightM":height,"cellCenters":centers,"sinrDb":[10.]*len(centers)})
        dependency={"jobId":"benchmark-only","result":{"sceneId":"benchmark","sceneVersion":1,"sceneSha256":source_hash,
                    "engine":"sionna-rt-2.0.1-cpu","gridResolutionM":grid,"layers":layers}}
        # The engine identifier is only a fixture contract. This benchmark never
        # uploads its synthetic radio data to the API or persists a radio task.
        options.update(tasks=tasks,maxDurationSeconds=500,maxLowLevelExpansions=max_expansions,maxCbsNodes=20,speedMps=15)
        started=time.perf_counter()
        try:
            result=plan_fleet({"snapshot":snapshot,"options":options},buildings,dependency)
            planning={"state":"SUCCEEDED","cbsExpandedNodes":result["cbsExpandedNodes"],
                      "totalLowLevelExpandedNodes":result["totalLowLevelExpandedNodes"],
                      "continuousSeparationAuditPassed":result["continuousSeparationAuditPassed"],
                      "geometryAndRadioAuditPassed":result["geometryAndRadioAuditPassed"],
                      "arrivalSeconds":[p["arrivalSeconds"] for p in result["paths"]]}
        except ValueError as exc:
            planning={"state":"FAILED","error":str(exc)}
        report["planning"]={**planning,"elapsedSeconds":time.perf_counter()-started,"tasks":tasks,
                            "radio":"SYNTHETIC constant 10 dB, not measured/simulated coverage"}
    return report


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path")
    parser.add_argument("--height-field",default="Height")
    parser.add_argument("--samples",type=int,default=200)
    parser.add_argument("--plan",action="store_true",help="Also benchmark bounded 3-UAV planning using explicitly synthetic radio")
    parser.add_argument("--grid",type=int,choices=(50,100),default=100)
    parser.add_argument("--max-expansions",type=int,default=10000)
    args=parser.parse_args()
    if not 1<=args.samples<=2000: parser.error("samples must be 1..2000")
    if not 1<=args.max_expansions<=100000: parser.error("max-expansions must be 1..100000")
    print(json.dumps(benchmark(args.path,args.height_field,args.samples,args.plan,args.grid,args.max_expansions),ensure_ascii=False,indent=2))
