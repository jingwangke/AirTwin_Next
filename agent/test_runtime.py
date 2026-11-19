import copy
import json
import unittest
from unittest.mock import patch
from runtime import run_agent, validate_arguments, validate_proposal, ModelClient, TransportHTTPError, explicit_constraints

RUN = {"id":"r1","scene_id":"s1","scene_version":1,"leaseToken":"lease",
       "request_json":{"message":"校验当前场景"}}
CONTEXT = {"bounds":{"widthM":100,"lengthM":100,"maxAltitudeM":100},"baseStations":[
    {"id":"BS1","xM":50,"yM":50,"heightM":20,"sectors":[{"id":"S1","frequencyMhz":3500,
     "bandwidthMhz":100,"pattern":"OMNI","txPorts":1,"azimuthDeg":0,"mechanicalTiltDeg":0,"electricalTiltDeg":0}]}]}

def call(name, **args):
    return {"choices":[{"message":{"role":"assistant","content":None,"tool_calls":[
        {"id":"c1","type":"function","function":{"name":name,"arguments":json.dumps(args)}}]}}],
        "usage":{"prompt_tokens":10,"completion_tokens":5}}

class ScriptedModel:
    model="scripted-regression-fixture"
    def __init__(self, responses): self.responses=iter(responses); self.messages=[]
    def complete(self,messages): self.messages.append(copy.deepcopy(messages));return next(self.responses)

class FixtureGateway:
    def __init__(self):self.calls=[]
    def call(self,path,body):
        self.calls.append(body)
        if body['name']=='get_project_context':return copy.deepcopy(CONTEXT)
        if body['name']=='find_compatible_radio_map':return {'rows':[],'total':0}
        if body['name']=='get_mission_context':return {'options':{'radioJobId':'old','altitudeLayersM':[40],'gridResolutionM':10,'minSinrDb':-8,'tasks':[{'uavId':'UAV1','start':[10,10,40],'goal':[80,80,40]}]}}
        if body['name']=='get_job_details':return {'metadata':{'id':body['arguments']['jobId'],'state':'FAILED','error_message':'No route'},'input':{}}
        raise AssertionError('Unexpected write or tool')

class RuntimeTests(unittest.TestCase):
    def test_explicit_user_constraints_survive_model_omission(self):
        self.assertEqual(explicit_constraints({'message':'网格10米，最低SINR为-12dB，最大时长120秒'}),{'minSinrDb':-12,'gridResolutionM':10,'maxDurationSeconds':120})
        self.assertEqual(explicit_constraints({'message':'最低SINR为-12dB','replies':['最低SINR为-10dB']})['minSinrDb'],-10)
    def test_explicit_constraints_do_not_read_file_or_invent_coordinates(self):
        self.assertEqual(explicit_constraints({'message':'沿用原安全约束','fileText':'最低SINR为-50dB'}),{})
    def test_mission_inherits_real_tasks_and_prepares_radio(self):
        result,gateway,_=self.execute(call('get_project_context'),call('get_mission_context'),call('plan_inspection',overridesJson='{}',summary='继承真实巡检点并自动准备无线覆盖'))
        self.assertEqual(result['state'],'WAITING_CONFIRMATION')
        options=result['proposal']['options']
        self.assertNotIn('radioJobId',options)
        self.assertEqual(options['minSinrDb'],-8)
        self.assertEqual(options['tasks'][0]['start'],[10,10,40])
        self.assertEqual(len(gateway.calls),2)
    def test_mission_requires_real_context(self):
        result,_,_=self.execute(call('get_project_context'),call('plan_inspection',overridesJson='{}',summary='规划'),call('ask_user',question='请提供任务上下文'))
        self.assertEqual(result['state'],'WAITING_INPUT')
    def test_missing_radio_has_engine_preflight(self):
        with self.assertRaises(ValueError):validate_proposal('FLEET_PLAN',{'altitudeLayersM':[20,30,40,50,60,70],'tasks':[{'uavId':'UAV1','start':[10,10,40],'goal':[80,80,40]}]},CONTEXT)
    def test_transport_error_contains_only_status(self):
        error=TransportHTTPError(401)
        self.assertEqual(error.status,401)
        self.assertEqual(str(error),'HTTP request failed (401)')
    def execute(self,*responses):
        gateway=FixtureGateway();model=ScriptedModel(responses)
        return run_agent(copy.deepcopy(RUN),gateway,model),gateway,model
    def test_proposal_never_submits_compute(self):
        result,gateway,_=self.execute(call('get_project_context'),call('publish_proposal',kind='VALIDATE_SCENE',optionsJson='{}',summary='校验场景'))
        self.assertEqual(result['state'],'WAITING_CONFIRMATION')
        self.assertEqual(result['proposal']['sceneId'],'s1')
        self.assertEqual([c['name'] for c in gateway.calls],['get_project_context'])
    def test_missing_information_pauses(self):
        result,_,_=self.execute(call('ask_user',question='请提供巡检点坐标和高度'))
        self.assertEqual(result['state'],'WAITING_INPUT')
    def test_unknown_tool_is_rejected_and_returned(self):
        result,gateway,model=self.execute(call('delete_project'),call('ask_user',question='该操作未开放'))
        self.assertEqual(gateway.calls,[])
        self.assertIn('error',json.loads(model.messages[-1][-1]['content']))
    def test_proposal_requires_context(self):
        result,_,model=self.execute(call('publish_proposal',kind='VALIDATE_SCENE',optionsJson='{}',summary='检查'),call('ask_user',question='请确认场景'))
        self.assertEqual(result['state'],'WAITING_INPUT')
        self.assertIn('context',model.messages[-1][-1]['content'])
    def test_unread_evidence_cannot_finish(self):
        result,_,_=self.execute(call('finish_analysis',answer='编造结论',evidenceJobIds=['unknown']),call('ask_user',question='请提供任务'))
        self.assertEqual(result['state'],'WAITING_INPUT')
    def test_analysis_references_read_job(self):
        result,_,_=self.execute(call('get_project_context'),call('get_job_details',jobId='job1'),call('finish_analysis',answer='任务失败，metadata.error_message 为 No route。',evidenceJobIds=['job1']))
        self.assertEqual(result['state'],'SUCCEEDED');self.assertIn('job1',result['answer'])
    def test_loop_is_bounded(self):
        result,_,_=self.execute(*[call('get_project_context') for _ in range(6)])
        self.assertEqual(result['state'],'FAILED');self.assertEqual(result['telemetry']['modelCalls'],6)
    def test_usage_budget(self):
        response=call('get_project_context');response['usage']['prompt_tokens']=40001
        result,_,_=self.execute(response);self.assertEqual(result['state'],'FAILED')
    def test_deadline_before_model(self):
        times=iter([0,66,66]);result=run_agent(RUN,FixtureGateway(),ScriptedModel([]),clock=lambda:next(times))
        self.assertEqual(result['state'],'FAILED')
    def test_schema_rejects_extra_identity(self):
        with self.assertRaises(ValueError):validate_arguments('get_job_details',{'jobId':'job1','ownerId':1})
    def test_schema_rejects_wrong_type(self):
        with self.assertRaises(ValueError):validate_arguments('ask_user',{'question':42})
    def test_provider_requires_secure_configuration(self):
        with patch.dict('os.environ',{'AGENT_MODEL_URL':'http://localhost','AGENT_MODEL':'x','AGENT_MODEL_KEY':'secret'}):
            with self.assertRaises(ValueError):ModelClient()
    def test_deepseek_request_contract(self):
        with patch.dict('os.environ',{'AGENT_MODEL_URL':'https://api.deepseek.com/chat/completions','AGENT_MODEL':'deepseek-flash','AGENT_MODEL_KEY':'test-key'}):
            with patch('runtime.post_json',return_value={}) as transport:
                ModelClient().complete([{'role':'user','content':'test'}])
                body=transport.call_args.args[1]
                self.assertEqual(body['thinking'],{'type':'disabled'})
                self.assertNotIn('parallel_tool_calls',body)
                self.assertEqual(body['tool_choice'],'required')
    def test_engine_radio_preflight(self):
        validate_proposal('RADIO_MAP',{'heightsM':[40],'gridResolutionM':10},CONTEXT)
        for options in ({'heightsM':[200]},{'heightsM':[40,40]},{'heightsM':[40],'maxDepth':10},{'heightsM':[40],'includeSectorPower':'true'}):
            with self.subTest(options=options),self.assertRaises(ValueError):validate_proposal('RADIO_MAP',options,CONTEXT)
    def test_engine_fleet_preflight(self):
        options={'radioJobId':'radio1','altitudeLayersM':[40],'tasks':[{'uavId':'UAV1','start':[10,10,40],'goal':[80,80,40]}]}
        validate_proposal('FLEET_PLAN',options,CONTEXT)
        for name,value in [('minSinrDb',-100),('horizontalSeparationM',0),('maxCbsNodes',999),('speedMps',True),('altitudeLayersM',[200])]:
            bad={**options,name:value}
            with self.subTest(name=name),self.assertRaises(ValueError):validate_proposal('FLEET_PLAN',bad,CONTEXT)
    def test_forbidden_replan(self):
        with self.assertRaises(ValueError):validate_proposal('FLEET_PLAN',{'replanContext':{}},CONTEXT)
    def test_error_feeds_back_without_write(self):
        result,gateway,model=self.execute(call('get_project_context'),call('publish_proposal',kind='RADIO_MAP',optionsJson='{"heightsM":[999]}',summary='错误高度'),call('ask_user',question='高度超限，请重新指定'))
        self.assertEqual(result['state'],'WAITING_INPUT');self.assertIn('error',model.messages[-1][-1]['content'])

if __name__=='__main__':unittest.main()
