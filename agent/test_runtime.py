import copy
import json
import unittest
from unittest.mock import patch
from runtime import run_agent, validate_arguments, validate_proposal, ModelClient, TransportHTTPError, explicit_constraints, tool_profile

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
    def __init__(self, responses): self.responses=iter(responses); self.messages=[]; self.tool_batches=[]
    def complete(self,messages,tools=None):
        self.messages.append(copy.deepcopy(messages));self.tool_batches.append(tools)
        return next(self.responses)

class FixtureGateway:
    def __init__(self):self.calls=[]
    def call(self,path,body):
        self.calls.append(body)
        if body['name']=='get_project_context':return copy.deepcopy(CONTEXT)
        if body['name']=='platform_query':return {'rows':[{'id':'asset1','filename':'stations.xlsx'}]}
        if body['name']=='preview_platform_operation':return {'action':body['arguments']['action'],'arguments':json.loads(body['arguments']['argumentsJson'])}
        if body['name']=='find_compatible_radio_map':return {'rows':[],'total':0}
        if body['name']=='get_mission_context':return {'options':{'radioJobId':'old','altitudeLayersM':[40],'gridResolutionM':10,'minSinrDb':-8,'tasks':[{'uavId':'UAV1','start':[10,10,40],'goal':[80,80,40]}]}}
        if body['name']=='get_job_details':return {'metadata':{'id':body['arguments']['jobId'],'state':'FAILED','error_message':'No route'},'input':{}}
        raise AssertionError('Unexpected write or tool')

class Crash(BaseException):pass

class DurableGateway(FixtureGateway):
    def __init__(self,crash_when=None):super().__init__();self.saved=None;self.seq=0;self.crash_when=crash_when;self.spans=[]
    def progress(self,run,seq,runtime,span=None):
        self.saved=copy.deepcopy(runtime);self.seq=seq
        if span:self.spans.append(copy.deepcopy(span))
        if self.crash_when and self.crash_when(runtime,span):raise Crash()
    def recovered(self):return {**copy.deepcopy(RUN),'runtime_json':self.saved,'runtime_seq':self.seq,'leaseToken':'new-lease','execution_round':0}

class RuntimeTests(unittest.TestCase):
    def test_daily_budget_denial_stops_before_model_request(self):
        from runtime import BudgetExceeded,Gateway
        class DeniedGateway(FixtureGateway):
            def progress(self,run,seq,runtime,span=None):raise BudgetExceeded('AGENT_DAILY_BUDGET_EXCEEDED')
        model=ScriptedModel([call('answer_question',answer='unused')])
        with self.assertRaises(BudgetExceeded):run_agent(copy.deepcopy(RUN),DeniedGateway(),model)
        self.assertEqual(model.messages,[])
        with patch('runtime.post_json',return_value={'code':429,'msg':'AGENT_DAILY_BUDGET_EXCEEDED'}):
            with self.assertRaises(BudgetExceeded):Gateway('http://fixture','secret').progress(RUN,1,{},None)
    def test_explicit_validation_kind_routes_to_compute_tools(self):
        profile,_,tools=tool_profile({'message':'只检查当前场景配置，生成 VALIDATE_SCENE 方案，options为空对象。'})
        self.assertEqual(profile,'compute');self.assertIn('publish_proposal',{t['function']['name'] for t in tools})
    def test_visible_conversation_memory_and_general_answer(self):
        run=copy.deepcopy(RUN);run['request_json']['message']='刚才代号是什么？数字孪生是什么？'
        run['conversation_context']=[{'user':'测试代号是 SKY42','assistant':'已记下','state':'SUCCEEDED'}]
        model=ScriptedModel([call('answer_question',answer='代号 SKY42。数字孪生是实体系统的数字映射。')]);gateway=FixtureGateway()
        result=run_agent(run,gateway,model)
        self.assertEqual(result['state'],'SUCCEEDED');self.assertIn('SKY42',result['answer']);self.assertFalse(gateway.calls)
        initial=json.loads(model.messages[0][1]['content'])
        self.assertEqual(initial['conversationHistory'],run['conversation_context'])
        self.assertEqual(initial['currentRequest'],run['request_json'])
    def test_followup_routing_does_not_force_computation_for_questions(self):
        history=[{'proposalKind':'RADIO_MAP'}]
        profile,prompt,tools=tool_profile({'message':'改成80米重新生成'},history)
        self.assertEqual(profile,'compute');self.assertIn('RADIO_MAP',prompt)
        self.assertIn('plan_inspection',{tool['function']['name'] for tool in tools})
        _,_,tools=tool_profile({'message':'数字孪生是什么'},history)
        self.assertIn('answer_question',{tool['function']['name'] for tool in tools})
    def test_heatmap_and_coverage_synonyms_use_compute_tools(self):
        for message in ['生成天河-石牌扩展区的60m高的热力图','生成60米高度的覆盖图']:
            profile,prompt,tools=tool_profile({'message':message})
            self.assertEqual(profile,'compute');self.assertIn('RADIO_MAP',prompt)
            self.assertIn('publish_proposal',{t['function']['name'] for t in tools})
        self.assertEqual(tool_profile({'message':'导出热力图结果'})[0],'mixed')
    def test_mixed_intent_can_read_assets_then_propose_scene_validation(self):
        run={**RUN,'request_json':{'message':'查看建筑文件并做区域校验'}}
        model=ScriptedModel([call('platform_query',query='list_assets',argumentsJson='{}'),call('get_project_context'),
            call('publish_proposal',kind='VALIDATE_SCENE',optionsJson='{}',summary='校验固定版本区域')])
        gateway=FixtureGateway();result=run_agent(run,gateway,model)
        self.assertEqual(result['state'],'WAITING_CONFIRMATION')
        self.assertEqual(result['proposal']['kind'],'VALIDATE_SCENE')
        self.assertEqual([item['name'] for item in gateway.calls],['platform_query','get_project_context'])
        self.assertIn('先提出修改方案',model.messages[0][0]['content'])
    def test_station_change_for_later_compute_only_previews_the_first_action(self):
        run={**RUN,'request_json':{'message':'把 BS1 功率改成 46 dBm 后重算 40m 覆盖'}}
        gateway=FixtureGateway();model=ScriptedModel([call('platform_query',query='get_scene',argumentsJson='{}'),
            call('propose_platform_operation',action='update_station',argumentsJson='{"stationId":"BS1","sectorId":"S1","expectedVersion":1,"patch":{"txPowerDbm":46}}',summary='保存功率修改后再重算覆盖')])
        result=run_agent(run,gateway,model)
        self.assertEqual(result['state'],'WAITING_CONFIRMATION')
        self.assertIsNone(result['proposal'])
        self.assertEqual(result['operation']['action'],'update_station')
        self.assertEqual([item['name'] for item in gateway.calls],['platform_query','preview_platform_operation'])
    def test_sinr_rsrp_conceptual_answer_does_not_need_project_context(self):
        request={'message':'无线覆盖中 SINR 和 RSRP 的区别是什么？','uiContext':{'selectedStationId':'BS1','activeHeightM':40,'activeMetric':'sinrDb'}}
        run={**RUN,'request_json':request};gateway=FixtureGateway()
        model=ScriptedModel([call('answer_question',answer='SINR 衡量信号与干扰噪声比，RSRP 衡量参考信号接收功率。')])
        result=run_agent(run,gateway,model)
        self.assertEqual(result['state'],'SUCCEEDED');self.assertEqual(gateway.calls,[])
        self.assertIn('answer_question',{tool['function']['name'] for tool in model.tool_batches[0]})
        self.assertEqual(json.loads(model.messages[0][1]['content'])['currentRequest'],request)
        self.assertIn('只读视口提示',model.messages[0][0]['content'])
    def test_batched_read_tools_are_consumed_without_dropping_the_response(self):
        response=call('get_project_context');other=call('get_mission_context')['choices'][0]['message']['tool_calls'][0];other['id']='c2'
        response['choices'][0]['message']['tool_calls'].append(other)
        result,gateway,_=self.execute(response,call('plan_inspection',overridesJson='{}',summary='规划'))
        self.assertEqual(result['state'],'WAITING_CONFIRMATION');self.assertEqual(len(gateway.calls),2)
        self.assertEqual(result['telemetry']['modelCalls'],2)
    def test_empty_tool_responses_pause_with_a_specific_protocol_code(self):
        empty={'choices':[{'message':{'content':'  ','tool_calls':[]},'finish_reason':'stop'}]}
        result,_,_=self.execute(empty,empty)
        self.assertEqual(result['state'],'WAITING_INPUT');self.assertIn('MODEL_NO_TOOL_CALL',result['answer'])
        self.assertEqual(result['telemetry']['modelCalls'],2)
    def test_clean_stopped_conceptual_reply_is_durable_without_a_tool(self):
        run={**RUN,'request_json':{'message':'RSRP 是什么？'}}
        response={'choices':[{'message':{'content':'  RSRP 是参考信号接收功率。  ','tool_calls':[]},'finish_reason':'stop'}]}
        gateway=DurableGateway(lambda state,span:bool(state['final']))
        with patch('builtins.print'):
            with self.assertRaises(Crash):run_agent(run,gateway,ScriptedModel([response]))
            gateway.crash_when=None
            result=run_agent(gateway.recovered(),gateway,ScriptedModel([]))
        self.assertEqual(result['state'],'SUCCEEDED');self.assertEqual(result['answer'],'RSRP 是参考信号接收功率。')
        self.assertEqual(result['telemetry']['modelCalls'],1);self.assertEqual(gateway.calls,[])
        self.assertEqual(gateway.spans[-1]['status'],'SUCCEEDED')
    def test_plain_response_cannot_close_a_platform_request_or_claim_execution(self):
        for message,content,reason in [('更新基站并校验区域','当然可以。','stop'),('什么是 SINR？并生成覆盖图','SINR 是一个比值。','stop'),
            ('什么是 SINR？','已提交计算。','stop'),('什么是 SINR？','SINR 衡量通信质量。','length')]:
            with self.subTest(message=message,content=content,reason=reason):
                run={**RUN,'request_json':{'message':message}}
                response={'choices':[{'message':{'content':content},'finish_reason':reason}]}
                result=run_agent(run,FixtureGateway(),ScriptedModel([response,response]))
                self.assertEqual(result['state'],'WAITING_INPUT')
                self.assertIn('MODEL_NO_TOOL_CALL',result['answer'])
    def test_malformed_tool_envelopes_do_not_become_plain_answers(self):
        run={**RUN,'request_json':{'message':'什么是 SINR？'}}
        for calls in ({},False,[{'id':'c1','function':{'name':[], 'arguments':'{}'}}]):
            with self.subTest(calls=calls):
                response={'choices':[{'message':{'content':'SINR 是一个比值。','tool_calls':calls},'finish_reason':'stop'}]}
                result=run_agent(run,FixtureGateway(),ScriptedModel([response,response]))
                self.assertEqual(result['state'],'WAITING_INPUT')
                self.assertIn('MODEL_NO_TOOL_CALL',result['answer'])
    def test_unsafe_batch_cannot_mix_a_proposal_and_reads(self):
        response=call('get_project_context');other=call('publish_proposal',kind='VALIDATE_SCENE',optionsJson='{}',summary='校验')['choices'][0]['message']['tool_calls'][0];other['id']='c2'
        response['choices'][0]['message']['tool_calls'].append(other)
        result,gateway,_=self.execute(response,call('ask_user',question='请确认需求'))
        self.assertEqual(result['state'],'WAITING_INPUT');self.assertEqual(gateway.calls,[])
    def test_inflight_read_tool_replay_has_new_span_and_consumes_budget(self):
        gateway=DurableGateway(lambda state,span:span and span['kind']=='tool_call' and span['status']=='RUNNING')
        with patch('builtins.print'):
            with self.assertRaises(Crash):run_agent(RUN,gateway,ScriptedModel([call('get_project_context')]))
            previous_seq=gateway.saved['activeTool']['seq'];gateway.crash_when=None
            result=run_agent(gateway.recovered(),gateway,ScriptedModel([call('publish_proposal',kind='VALIDATE_SCENE',optionsJson='{}',summary='校验')]))
        self.assertEqual(result['state'],'WAITING_CONFIRMATION');self.assertEqual(result['telemetry']['toolCalls'],3)
        replay=next(s for s in gateway.spans if s['kind']=='tool_call' and s['seq']>previous_seq)
        self.assertGreater(replay['seq'],previous_seq)
    def test_resume_after_saved_model_response_does_not_call_model_again(self):
        gateway=DurableGateway(lambda state,span:span and span['kind']=='model_call' and span['status']=='SUCCEEDED')
        with patch('builtins.print'):
            with self.assertRaises(Crash):run_agent(RUN,gateway,ScriptedModel([call('ask_user',question='请提供坐标')]))
            gateway.crash_when=None
            result=run_agent(gateway.recovered(),gateway,ScriptedModel([]))
        self.assertEqual(result['state'],'WAITING_INPUT');self.assertEqual(result['leaseToken'],'new-lease')
        self.assertEqual(result['telemetry']['modelCalls'],1);self.assertEqual(result['telemetry']['usage']['prompt_tokens'],10)
    def test_resume_after_completed_tool_restores_context_and_skips_tool(self):
        gateway=DurableGateway(lambda state,span:span and span['kind']=='tool_call' and span['status']=='SUCCEEDED')
        with patch('builtins.print'):
            with self.assertRaises(Crash):run_agent(RUN,gateway,ScriptedModel([call('get_project_context')]))
            self.assertIsNotNone(gateway.saved['context']);gateway.crash_when=None
            result=run_agent(gateway.recovered(),gateway,ScriptedModel([call('publish_proposal',kind='VALIDATE_SCENE',optionsJson='{}',summary='校验')]))
        self.assertEqual(result['state'],'WAITING_CONFIRMATION');self.assertEqual(len(gateway.calls),1)
        self.assertEqual(result['telemetry']['modelCalls'],2)
    def test_ready_checkpoint_can_be_delivered_again_without_model_or_tools(self):
        gateway=DurableGateway()
        with patch('builtins.print'):
            first=run_agent(RUN,gateway,ScriptedModel([call('ask_user',question='请提供坐标')]))
            recovered=run_agent(gateway.recovered(),gateway,ScriptedModel([]))
        self.assertEqual(first['state'],recovered['state']);self.assertEqual(len(gateway.spans),4)
    def test_checkpoint_model_version_mismatch_is_rejected(self):
        run={**RUN,'runtime_json':{'schema':1,'promptVersion':'unknown-version'}}
        with self.assertRaises(ValueError):run_agent(run,DurableGateway(),ScriptedModel([]))
    def test_resumption_does_not_reset_call_budget(self):
        gateway=DurableGateway()
        with patch('builtins.print'):run_agent(RUN,gateway,ScriptedModel([call('ask_user',question='请补充')]))
        gateway.saved.update(final=None,modelCalls=8,pending=None,activeTool=None)
        with patch('builtins.print'):result=run_agent(gateway.recovered(),gateway,ScriptedModel([]))
        self.assertEqual(result['state'],'FAILED');self.assertEqual(result['telemetry']['modelCalls'],8)
    def test_platform_query_uses_resource_evidence(self):
        result,gateway,_=self.execute(call('platform_query',query='list_assets',argumentsJson='{}'),call('finish_analysis',answer='项目文件中有 stations.xlsx。',evidenceJobIds=['platform:list_assets']))
        self.assertEqual(result['state'],'SUCCEEDED');self.assertEqual(len(gateway.calls),1)
    def test_platform_write_only_previews(self):
        result,gateway,_=self.execute(call('propose_platform_operation',action='update_project',argumentsJson='{"name":"Updated"}',summary='修改项目名称为 Updated'))
        self.assertEqual(result['state'],'WAITING_CONFIRMATION');self.assertIsNone(result['proposal'])
        self.assertEqual(result['operation']['arguments']['name'],'Updated')
        self.assertEqual(gateway.calls[0]['name'],'preview_platform_operation')
    def test_platform_arbitrary_url_not_a_tool(self):
        with self.assertRaises(ValueError):validate_arguments('platform_query',{'query':'http://internal/admin','argumentsJson':'{}'})
        with self.assertRaises(ValueError):validate_arguments('propose_platform_operation',{'action':'run_sql','argumentsJson':'{}','summary':'x'})
    def test_platform_evidence_must_be_read(self):
        result,_,_=self.execute(call('finish_analysis',answer='假文件',evidenceJobIds=['platform:list_assets']),call('ask_user',question='请先查询文件'))
        self.assertEqual(result['state'],'WAITING_INPUT')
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
        run=copy.deepcopy(RUN)
        return run_agent(run,gateway,model),gateway,model
    def test_all_profiles_expose_the_unified_catalog(self):
        profiles=[tool_profile({'message':message}) for message in ('规划三架无人机巡检','列出建筑文件','查看建筑文件并做区域校验','RSRP 是什么？')]
        self.assertEqual([profile for profile,_,_ in profiles],['compute','platform','mixed','general'])
        for _,_,tools in profiles:
            self.assertEqual(tools,profiles[0][2])
            self.assertTrue({'plan_inspection','platform_query','propose_platform_operation','answer_question'}<={t['function']['name'] for t in tools})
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
        result,_,_=self.execute(*[call('get_project_context') for _ in range(8)])
        self.assertEqual(result['state'],'FAILED');self.assertEqual(result['telemetry']['modelCalls'],8)
        accepted,_,_=self.execute(*[call('get_project_context') for _ in range(7)],call('publish_proposal',kind='VALIDATE_SCENE',optionsJson='{}',summary='校验'))
        self.assertEqual(accepted['state'],'WAITING_CONFIRMATION');self.assertEqual(accepted['telemetry']['modelCalls'],8)
    def test_usage_budget(self):
        for reported in (40001,'40001'):
            response=call('get_project_context');response['usage']['prompt_tokens']=reported
            result,_,_=self.execute(response);self.assertEqual(result['state'],'FAILED')
    def test_partial_provider_usage_does_not_refund_server_reservation(self):
        response=call('answer_question',answer='SINR 衡量信号与干扰噪声比。');response['usage']={'prompt_tokens':100}
        gateway=DurableGateway()
        with patch('builtins.print'):result=run_agent(RUN,gateway,ScriptedModel([response]))
        self.assertEqual(result['telemetry']['usage']['prompt_tokens'],100)
        completed=next(s for s in gateway.spans if s['kind']=='model_call' and s['status']=='SUCCEEDED')
        self.assertFalse(completed['tokensKnown'])
    def test_deadline_before_model(self):
        times=iter([0,90.001,90.001]);result=run_agent(RUN,FixtureGateway(),ScriptedModel([]),clock=lambda:next(times))
        self.assertEqual(result['state'],'FAILED')
        times=iter([0,89.999,90,90]);result=run_agent(RUN,FixtureGateway(),ScriptedModel([call('ask_user',question='请选择区域')]),clock=lambda:next(times))
        self.assertEqual(result['state'],'WAITING_INPUT')
        times=iter([0,89.999,90.001,90.001]);result=run_agent(RUN,FixtureGateway(),ScriptedModel([call('ask_user',question='请选择区域')]),clock=lambda:next(times))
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
