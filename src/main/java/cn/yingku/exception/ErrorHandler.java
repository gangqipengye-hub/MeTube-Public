package cn.yingku.exception;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import java.util.Map;

@RestControllerAdvice
public class ErrorHandler {
    private static final org.slf4j.Logger log=org.slf4j.LoggerFactory.getLogger(ErrorHandler.class);
    @ExceptionHandler(DuplicateVideoException.class) public ResponseEntity<?> duplicate(DuplicateVideoException e){return ResponseEntity.status(409).body(Map.of("code","DUPLICATE_VIDEO","message",e.getMessage()));}
    @ExceptionHandler(AppException.class) public ResponseEntity<?> app(AppException e){return error(e.status,e.getMessage());}
    @ExceptionHandler(DataIntegrityViolationException.class) public ResponseEntity<?> conflict(Exception e){return error(409,"名称已存在，或该记录仍有关联数据");}
    @ExceptionHandler(MaxUploadSizeExceededException.class) public ResponseEntity<?> large(Exception e){return error(413,"视频最大 1 GB，封面最大 5 MB");}
    @ExceptionHandler({IllegalArgumentException.class,MissingServletRequestParameterException.class,MethodArgumentTypeMismatchException.class,org.springframework.http.converter.HttpMessageNotReadableException.class,org.springframework.web.multipart.support.MissingServletRequestPartException.class})
    public ResponseEntity<?> bad(Exception e){return error(400,"请求参数不正确，请检查输入");}
    @ExceptionHandler({NoResourceFoundException.class,NoHandlerFoundException.class}) public ResponseEntity<?> notFound(Exception e){return error(404,"页面或资源不存在");}
    @ExceptionHandler(HttpRequestMethodNotSupportedException.class) public ResponseEntity<?> method(Exception e){return error(405,"不支持该请求方式");}
    @ExceptionHandler(HttpMediaTypeNotSupportedException.class) public ResponseEntity<?> mediaType(Exception e){return error(415,"不支持该内容类型");}
    @ExceptionHandler(AsyncRequestNotUsableException.class) public void clientGone(AsyncRequestNotUsableException e){log.debug("Client closed the connection: {}",e.toString());}
    @ExceptionHandler(Exception.class) public ResponseEntity<?> other(Exception e,HttpServletResponse response){
        // A response that is already on the wire (video streaming, cover images)
        // cannot be replaced by a JSON error page; writing one only produces a
        // converter failure on top of the original problem.
        String type=response.getContentType();
        if(response.isCommitted()||(type!=null&&(type.startsWith("video/")||type.startsWith("audio/")||type.startsWith("image/")))){
            log.debug("Request failed while streaming a media response: {}",e.toString());
            return ResponseEntity.status(500).build();
        }
        log.error("Request failed",e);return error(500,"服务暂时不可用，请查看本地服务日志");
    }
    private ResponseEntity<?> error(int code,String message){return ResponseEntity.status(code).body(Map.of("message",message));}
}
