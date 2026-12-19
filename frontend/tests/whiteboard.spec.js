import {openTwin} from './twinWorkspace.js'
import {test,expect} from '@playwright/test'
import {compile,response,candidates} from '../src/components/twin/experiment.js'
test.use({launchOptions:{args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']}})
test.setTimeout(180000)
test('graph checks and response colors',()=>{
 const nodes=[{id:'tumor'},{id:'output'},{id:'plan'},{id:'a',data:{kind:'drug',drug:'A',start:0,end:10}}].map(n=>({...n,data:n.data||{}}))
 const edges=[{source:'tumor',target:'plan'},{source:'plan',target:'output'},{source:'a',target:'plan'}]
 const clones=[{cloneId:'x',exclusivePopulationFraction:1}]
 const config=compile(nodes,edges,clones,10,{x:0},{A:{x:.1}})
 expect(config.scenarioConfiguration.drugKillRatesPerDay.A.x).toBe(.1)
 expect(()=>compile(nodes,[...edges,{source:'output',target:'tumor'}],clones,10,{x:0},{A:{x:.1}})).toThrow(/Circular/)
 expect(()=>compile(nodes,edges,clones,10,{x:''},{A:{x:.1}})).toThrow(/numeric/)
 expect(response(1,null,1,2).label).toBe('Unknown')
 expect(response(.4,1,1,2).label).toBe('Modeled response (≤50% of control)')
 expect(response(.8,1,1,2).color).toBe('#F59E0B')
 expect(response(1,1,1,0).color).toBe('#EF4444')
 expect(candidates({evidence:[{therapyIds:['A']}]})).toHaveLength(1)
})
test('drag drugs into integrated twin, edit graph and validate',async({page})=>{
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('https://fonts.googleapis.com/**',r=>r.abort())
 await openTwin(page)
 await expect(page.getByText('Drug experimentation whiteboard')).toBeVisible({timeout:30000})
 const card=page.locator('.wb-layout article').first()
 const label=await card.locator('b').innerText()
 await card.dragTo(page.locator('.wb-zone'))
 await expect(page.locator('.react-flow__node').filter({hasText:label})).toHaveCount(1)
 await page.getByLabel('Growth C1',{exact:true}).fill('0.02')
 await page.getByRole('button',{name:'Reset experiment',exact:true}).click()
 await expect(page.locator('.react-flow__node')).toHaveCount(3)
 await page.getByRole('button',{name:'Add '+label,exact:true}).click()
 await expect(page.getByText('Previous results belong to an earlier configuration.',{exact:false})).toBeVisible()
 await page.getByRole('button',{name:'Remove drug',exact:true}).click()
 await expect(page.locator('.react-flow__node')).toHaveCount(3)
 await page.getByLabel('Visualization mode').selectOption('Clone Identity')
 await page.getByLabel('Visualization mode').selectOption('Treatment Response')
 await page.getByRole('button',{name:'Add '+label,exact:true}).click()
 for(const field of await page.locator('.tt-plan input[type=number]').all()){
   const name=await field.getAttribute('aria-label')
   if(name?.startsWith('Growth'))await field.fill('0.02')
 }
 for(const field of await page.locator('.tt-plan label').filter({hasText:'kill'}).locator('input').all())await field.fill('0.1')
 await expect(page.getByRole('button',{name:'Run Simulation Again'})).toBeEnabled()
 const posted=page.waitForResponse(r=>r.url().includes('/twin-engine/simulation/run'),{timeout:45000})
 await page.getByRole('button',{name:'Run Simulation Again'}).click()
 const result=await posted
 expect(result.status()).toBe(200)
 await expect(page.locator('.tt-caption').last()).toContainText('Experiment 1',{timeout:45000})
 expect(errors).toEqual([])
})

