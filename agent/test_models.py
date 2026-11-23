import unittest
from unittest.mock import patch
from runtime import ModelClient
from models import resolve


class ModelRoutingTests(unittest.TestCase):
    def test_openai_routes_with_own_key_and_parameters(self):
        with patch.dict('os.environ', {'AGENT_OPENAI_KEY':'openai-fixture','AGENT_OPENAI_MODEL':'fixture-gpt'}, clear=True):
            binding=resolve('openai');binding.pop('key')
            with patch('runtime.post_json',return_value={}) as transport:
                client=ModelClient('openai',binding);client.complete([{'role':'user','content':'test'}])
                url,body,headers=transport.call_args.args
                self.assertEqual(url,'https://api.openai.com/v1/chat/completions')
                self.assertEqual(body['model'],'fixture-gpt')
                self.assertEqual(headers['Authorization'],'Bearer openai-fixture')
                self.assertEqual(body['max_completion_tokens'],2500)
                self.assertNotIn('max_tokens',body);self.assertNotIn('thinking',body)

    def test_missing_key_never_falls_back_to_deepseek(self):
        with patch.dict('os.environ',{'AGENT_MODEL_KEY':'deepseek-fixture'},clear=True):
            with self.assertRaises(ValueError):ModelClient('openai')
            with self.assertRaises(ValueError):ModelClient('unknown')

    def test_model_name_is_required_from_environment(self):
        for profile,env_key in [('default','AGENT_MODEL_KEY'),('openai','AGENT_OPENAI_KEY'),('qwen','AGENT_QWEN_KEY')]:
            with self.subTest(profile=profile),patch.dict('os.environ',{env_key:'fixture'},clear=True):
                with self.assertRaises(ValueError):ModelClient(profile)

    def test_recovery_pins_model_endpoint_and_options(self):
        with patch.dict('os.environ',{'AGENT_OPENAI_KEY':'fixture','AGENT_OPENAI_MODEL':'env-selected-model'},clear=True):
            binding=resolve('openai');binding.pop('key')
            for field,value in [('model','changed'),('url','https://other.example.com/chat/completions'),('options',{})]:
                changed={**binding,field:value}
                with self.subTest(field=field),self.assertRaises(ValueError):ModelClient('openai',changed)
            # Key rotation is allowed; credentials are never checkpointed.
            with patch.dict('os.environ',{'AGENT_OPENAI_KEY':'rotated'}):
                self.assertEqual(ModelClient('openai',binding).key,'rotated')

    def test_qwen_and_custom_protocol(self):
        env={'AGENT_QWEN_KEY':'fixture','AGENT_QWEN_MODEL':'env-qwen','AGENT_QWEN_URL':'https://example.com/v1/chat/completions',
             'AGENT_CUSTOM_KEY':'custom-fixture','AGENT_CUSTOM_MODEL':'custom-model','AGENT_CUSTOM_URL':'https://custom.example.com/v1/chat/completions'}
        with patch.dict('os.environ',env,clear=True),patch('runtime.post_json',return_value={}) as transport:
            ModelClient('qwen').complete([],tools=[{'function':{'name':'ask_user'}}])
            self.assertFalse(transport.call_args.args[1]['enable_thinking'])
            self.assertEqual(transport.call_args.args[1]['tool_choice']['function']['name'],'ask_user')
            ModelClient('custom').complete([])
            self.assertEqual(transport.call_args.args[1]['model'],'custom-model')

    def test_unsafe_endpoint_rejected(self):
        for url in ('http://example.com','https://user:pw@example.com/v1','https://example.com/v1?key=x','https://example.com/v1#key'):
            with patch.dict('os.environ',{'AGENT_OPENAI_KEY':'fixture','AGENT_OPENAI_MODEL':'env-model','AGENT_OPENAI_URL':url},clear=True),self.assertRaises(ValueError):ModelClient('openai')

    def test_multiple_models_of_same_provider_are_environment_driven(self):
        import json
        rows=[{'id':name,'provider':'OpenAI','modelEnv':'AGENT_'+name.upper()+'_MODEL',
               'urlEnv':'AGENT_OPENAI_URL','url':'https://api.openai.com/v1/chat/completions',
               'keyEnv':'AGENT_OPENAI_KEY','tokenParameter':'max_completion_tokens','options':{}}
              for name in ('fast','strong')]
        with patch.dict('os.environ',{'AGENT_MODELS_JSON':json.dumps(rows),'AGENT_OPENAI_KEY':'fixture',
                'AGENT_FAST_MODEL':'configured-fast','AGENT_STRONG_MODEL':'configured-strong'},clear=True):
            self.assertEqual(ModelClient('fast').model,'configured-fast')
            self.assertEqual(ModelClient('strong').model,'configured-strong')

if __name__=='__main__':unittest.main()
