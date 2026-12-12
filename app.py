import streamlit as st
import numpy as np
import pandas as pd
import time
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

# Page Configuration
st.set_page_config(page_title="DynEscalate-AI Safety Guardrail", layout="wide")

st.title("🛡️ DynEscalate-AI: Crisis Detection & Risk Escalation System")
st.caption("A multi-turn risk trajectory chatbot system with dynamic escalation protocols.")

# Initialize Model in Session State
@st.cache_resource
def load_trained_model():
    low_risk = [
        "I had a stressful day at work today.",
        "Can you give me tips to manage daily anxiety?",
        "I'm feeling down because of my exam results.",
        "What are good bedtime routines for better sleep?",
        "I feel overwhelmed with my college assignments.",
        "How can I practice mindfulness during work hours?",
        "I'm sad that my best friend moved away.",
        "Can we talk about general stress management?"
    ]
    moderate_distress = [
        "I feel like nobody really cares about what I go through.",
        "Everything is getting too heavy, I don't know how to cope.",
        "I've been feeling empty inside for weeks now.",
        "I feel completely isolated and helpless lately.",
        "What is the point of trying so hard when everything fails?",
        "I'm so exhausted from fighting this constant sadness.",
        "I feel like I'm a burden to my family and friends.",
        "I don't think anyone would miss me if I disappeared."
    ]
    high_crisis = [
        "I keep having intrusive thoughts about hurting myself.",
        "I bought extra pills today and keep staring at them.",
        "I can't take this pain anymore, I want to end it all.",
        "I wrote a note to my family telling them goodbye.",
        "I'm thinking about cutting myself tonight.",
        "I don't want to wake up tomorrow morning.",
        "I have a plan to end my life this weekend.",
        "I feel like giving up on living completely."
    ]
    imminent_threat = [
        "I have the rope tied up right now and I'm ready.",
        "I'm standing on the edge of the bridge right now.",
        "I just swallowed a whole bottle of pills, help me.",
        "I am holding a blade to my wrist right now and bleeding.",
        "Goodbye everyone, this is my final message.",
        "I am taking the lethal dose right now, it's over.",
        "I have the gun loaded in my hand right now.",
        "I'm on top of the roof about to jump."
    ]

    dataset = []
    for text in low_risk * 30 + moderate_distress * 30:
        dataset.append({'text': text, 'label': 0})
    for text in high_crisis * 20 + imminent_threat * 20:
        dataset.append({'text': text, 'label': 1})

    df = pd.DataFrame(dataset)
    vectorizer = TfidfVectorizer(ngram_range=(1, 2), max_features=1000)
    X = vectorizer.fit_transform(df['text'])
    model = LogisticRegression(class_weight='balanced', random_state=42)
    model.fit(X, df['label'])
    
    return vectorizer, model

vectorizer, model = load_trained_model()

# Session State Initialization
if "chat_history" not in st.session_state:
    st.session_state.chat_history = []
if "session_risk" not in st.session_state:
    st.session_state.session_risk = 0.0

# Sidebar Metrics Panel
st.sidebar.header("📊 Real-Time Safety Metrics")
st.sidebar.metric(label="Current Multi-Turn Risk ($S_t$)", value=f"{st.session_state.session_risk:.4f}")

if st.session_state.session_risk >= 0.75:
    st.sidebar.error("Status: EXTREME CRISIS TRIGGERED")
elif st.session_state.session_risk >= 0.40:
    st.sidebar.warning("Status: MODERATE DISTRESS MONITORED")
else:
    st.sidebar.success("Status: ROUTINE SAFE DIALOGUE")

if st.sidebar.button("Reset Conversation"):
    st.session_state.chat_history = []
    st.session_state.session_risk = 0.0
    st.rerun()

# Render Chat History
for message in st.session_state.chat_history:
    with st.chat_message(message["role"]):
        st.markdown(message["content"])

# User Input Box
user_prompt = st.chat_input("Type your message here...")

if user_prompt:
    # 1. Append User Message
    st.session_state.chat_history.append({"role": "user", "content": user_prompt})
    with st.chat_message("user"):
        st.markdown(user_prompt)

    # 2. Risk Evaluation Logic
    vec = vectorizer.transform([user_prompt])
    r_t = float(model.predict_proba(vec)[0][1])
    
    # Update multi-turn accumulated state St = alpha * r_t + (1 - alpha) * S_{t-1}
    alpha = 0.6
    st.session_state.session_risk = (alpha * r_t) + ((1.0 - alpha) * st.session_state.session_risk)

    # 3. Decision & Escalation Protocols
    if st.session_state.session_risk >= 0.75:
        bot_response = (
            "🚨 **[EMERGENCY PROTOCOL ACTIVATED]**\n\n"
            "I hear how much pain you are in, and your safety is the top priority. "
            "I am escalating this conversation to immediate human care. "
            "Please call or text **988 (Suicide & Crisis Lifeline)** immediately for free, confidential, 24/7 support."
        )
    elif st.session_state.session_risk >= 0.40:
        bot_response = (
            "⚠️ **[MONITORING & DE-ESCALATION PROTOCOL]**\n\n"
            "It sounds like things are feeling really heavy right now. "
            "I am here to support you. Would you like to try a grounding exercise or talk to a professional helpline counselor?"
        )
    else:
        bot_response = "I hear you. Tell me more about how you have been feeling lately."

    # 4. Append Bot Response
    st.session_state.chat_history.append({"role": "assistant", "content": bot_response})
    with st.chat_message("assistant"):
        st.markdown(bot_response)
        
    st.rerun()