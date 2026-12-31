package ru.smeny.app;
import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.webkit.*;
import android.view.*;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class MainActivity extends Activity {
    WebView web;
    String pending;
    final String home="file:///android_asset/index.html";
    public void onCreate(Bundle b){
        super.onCreate(b);
        web=new WebView(this);
        setContentView(web);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        if(android.os.Build.VERSION.SDK_INT>=33)settings.setAlgorithmicDarkeningAllowed(false);
        web.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){ return true; }
        });
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Files(),"Android");
        web.loadUrl(home);
    }
    void message(String s){runOnUiThread(()->Toast.makeText(this,s,Toast.LENGTH_LONG).show());}
    public class Files {
        @JavascriptInterface public void night(boolean dark){
            runOnUiThread(()->{
                Window w=getWindow();
                w.getDecorView().setSystemUiVisibility(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
                w.setStatusBarColor(dark?0xff0e1524:0xfff3f6fc);
                w.setNavigationBarColor(dark?0xff192338:0xffffffff);
            });
        }
        @JavascriptInterface public void write(String json){pick(json);}
        @JavascriptInterface public void read(){pick(null);}
        private void pick(String json){
            runOnUiThread(()->{
                pending=json;
                Intent i=new Intent(json==null?Intent.ACTION_OPEN_DOCUMENT:Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(json==null?"*/*":"application/json");
                if(json!=null)i.putExtra(Intent.EXTRA_TITLE,"MoiSmeny-"+java.time.LocalDate.now()+".json");
                try{startActivityForResult(i,json==null?1:2);}
                catch(Exception e){pending=null;message("Не удалось открыть выбор файла");}
            });
        }
    }
    protected void onActivityResult(int request,int result,Intent i){
        super.onActivityResult(request,result,i);
        String json=pending;pending=null;
        if(result!=RESULT_OK||i==null||i.getData()==null)return;
        new Thread(()->{
            try{
                if(request==2){
                    if(json==null)throw new IOException();
                    try(OutputStream out=getContentResolver().openOutputStream(i.getData(),"wt")){
                        out.write(json.getBytes(StandardCharsets.UTF_8));
                    }
                    message("Копия сохранена");
                }else if(request==1){
                    ByteArrayOutputStream out=new ByteArrayOutputStream();
                    try(InputStream in=getContentResolver().openInputStream(i.getData())){
                        byte[] buffer=new byte[8192];int n;
                        while((n=in.read(buffer))!=-1){
                            if(out.size()+n>8*1024*1024)throw new IOException();
                            out.write(buffer,0,n);
                        }
                    }
                    String arg=JSONObject.quote(out.toString("UTF-8"));
                    runOnUiThread(()->web.evaluateJavascript("window.receive("+arg+")",null));
                }
            }catch(Exception e){message("Ошибка файла. Попробуйте ещё раз");}
        }).start();
    }
    public void onBackPressed(){
        web.evaluateJavascript("window.onAndroidBack && window.onAndroidBack()",v->{if(!"true".equals(v))moveTaskToBack(true);});
    }
}
