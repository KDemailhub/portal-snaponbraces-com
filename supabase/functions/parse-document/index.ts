import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js/cors'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const auth = req.headers.get('Authorization')
    if (!auth?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }
    const { fileUrl, context } = await req.json()
    if (!fileUrl) {
      return new Response(JSON.stringify({ error: 'fileUrl is required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const lovableApiKey = Deno.env.get('LOVABLE_API_KEY')
    if (!lovableApiKey) {
      return new Response(JSON.stringify({ error: 'LOVABLE_API_KEY not configured' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Determine if it's an image or PDF
    const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|tiff)(\?|$)/i.test(fileUrl)
    const isPdf = /\.pdf(\?|$)/i.test(fileUrl)

    const prompt = `You are analyzing a dental/orthodontic clinical document.
${context ? `Context: ${context}` : ''}

Extract and return a JSON object with these fields:
- "extracted_text": Full text content from the document
- "instructions": A concise summary of clinical instructions found
- "tooth_numbers": Array of tooth numbers mentioned (FDI notation)
- "clinical_notes": Key clinical observations
- "category": One of: "prescription", "impression", "radiograph", "photograph", "lab_instructions", "report", "other"

Return ONLY valid JSON, no markdown.`

    // Call Lovable AI (Gemini 2.5 Flash)
    const aiResponse = await fetch('https://api.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${lovableApiKey}`,
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [
          {
            role: 'user',
            content: isImage
              ? [
                  { type: 'text', text: prompt },
                  { type: 'image_url', image_url: { url: fileUrl } },
                ]
              : [{ type: 'text', text: `${prompt}\n\nDocument URL: ${fileUrl}\nPlease analyze this document.` }],
          },
        ],
        max_tokens: 2000,
      }),
    })

    if (!aiResponse.ok) {
      const errText = await aiResponse.text()
      console.error('AI API error:', errText)
      return new Response(JSON.stringify({ error: 'AI processing failed' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const aiData = await aiResponse.json()
    const content = aiData.choices?.[0]?.message?.content || ''

    // Try to parse JSON from the response
    let parsed: any = {}
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0])
      }
    } catch {
      parsed = { extracted_text: content, instructions: '', tooth_numbers: [], clinical_notes: '', category: 'other' }
    }

    return new Response(JSON.stringify({ success: true, data: parsed }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  } catch (err) {
    console.error('Parse document error:', err)
    return new Response(JSON.stringify({ error: 'Internal error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
